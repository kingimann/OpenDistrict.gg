//! openwar-pgbridge: lets the OkayScript server reach a PostgreSQL that needs TLS and SCRAM-SHA-256 (Supabase).
//!
//! OkayScript has no cryptography yet, so its PostgreSQL client can only log in with "trust" or a cleartext password
//! and cannot speak TLS. This bridge listens on a local address, accepts the OkayScript client's plain connection
//! (asking it for a local password when one is set), opens its own connection to the real database with TLS, logs in
//! with SCRAM-SHA-256 (or MD5 / cleartext if the server asks for those), and from then on copies bytes both ways.
//! The OkayScript side never sees the real database password. To be removed once OkayScript has TLS and SCRAM.
//!
//! Settings (environment):
//!   PGBRIDGE_LISTEN          local address to listen on (default 127.0.0.1:6432); keep it on loopback
//!   PGBRIDGE_LOCAL_PASSWORD  password the OkayScript client must send (cleartext, loopback only); empty: none asked
//!   PGBRIDGE_UPSTREAM        host:port of the real database (e.g. aws-0-ca-central-1.pooler.supabase.com:5432)
//!   PGBRIDGE_USER            database user (Supabase session pooler: postgres.<project-ref>)
//!   PGBRIDGE_PASSWORD        database password
//!   PGBRIDGE_DATABASE        database name (default postgres)
//!   PGBRIDGE_CA_FILE         optional PEM file of extra trusted CA certificates (Supabase's CA, or a test CA)
//!   PGBRIDGE_TLS             "require" (default) or "disable" (only for local testing without TLS)
//!
//! Protocol: PostgreSQL 16 documentation chapter 55 (55.2.1 start-up, 55.2.3 SASL, 55.3 SSL session encryption).

use std::env;
use std::io;
use std::net::SocketAddr;
use std::sync::Arc;

use postgres_protocol::authentication::md5_hash;
use postgres_protocol::authentication::sasl::{ChannelBinding, ScramSha256, SCRAM_SHA_256};
use tokio::io::{AsyncRead, AsyncReadExt, AsyncWrite, AsyncWriteExt};
use tokio::net::{TcpListener, TcpStream};
use tokio_rustls::rustls::pki_types::ServerName;
use tokio_rustls::rustls::{ClientConfig, RootCertStore};
use tokio_rustls::TlsConnector;

const SSL_REQUEST: i32 = 80877103;
const CANCEL_REQUEST: i32 = 80877102;
const GSSENC_REQUEST: i32 = 80877104;
const PROTOCOL_3: i32 = 196608;
const MAX_STARTUP: usize = 10_000;
const MAX_MESSAGE: usize = 1 << 20; // authentication messages are small

#[derive(Clone)]
struct Config {
    listen: SocketAddr,
    local_password: String,
    upstream_host: String,
    upstream_port: u16,
    user: String,
    password: String,
    database: String,
    tls: Option<TlsConnector>,
}

fn env_or(name: &str, fallback: &str) -> String {
    env::var(name).unwrap_or_else(|_| fallback.to_string())
}

fn config() -> Result<Config, String> {
    let listen: SocketAddr = env_or("PGBRIDGE_LISTEN", "127.0.0.1:6432")
        .parse()
        .map_err(|e| format!("PGBRIDGE_LISTEN: {e}"))?;
    let upstream = env::var("PGBRIDGE_UPSTREAM").map_err(|_| "PGBRIDGE_UPSTREAM is not set".to_string())?;
    let (host, port) = match upstream.rsplit_once(':') {
        Some((h, p)) => (h.trim_matches(|c| c == '[' || c == ']').to_string(), p.parse().map_err(|_| "bad upstream port")?),
        None => (upstream.clone(), 5432),
    };
    let tls = match env_or("PGBRIDGE_TLS", "require").as_str() {
        "disable" => None,
        "require" => {
            let mut roots = RootCertStore::empty();
            roots.extend(webpki_roots::TLS_SERVER_ROOTS.iter().cloned());
            if let Ok(path) = env::var("PGBRIDGE_CA_FILE") {
                let pem = std::fs::read(&path).map_err(|e| format!("PGBRIDGE_CA_FILE {path}: {e}"))?;
                for cert in rustls_pemfile::certs(&mut pem.as_slice()) {
                    let cert = cert.map_err(|e| format!("PGBRIDGE_CA_FILE: {e}"))?;
                    roots.add(cert).map_err(|e| format!("PGBRIDGE_CA_FILE: {e}"))?;
                }
            }
            let cfg = ClientConfig::builder().with_root_certificates(roots).with_no_client_auth();
            Some(TlsConnector::from(Arc::new(cfg)))
        }
        other => return Err(format!("PGBRIDGE_TLS must be require or disable, not {other}")),
    };
    Ok(Config {
        listen,
        local_password: env_or("PGBRIDGE_LOCAL_PASSWORD", ""),
        upstream_host: host,
        upstream_port: port,
        user: env::var("PGBRIDGE_USER").map_err(|_| "PGBRIDGE_USER is not set".to_string())?,
        password: env_or("PGBRIDGE_PASSWORD", ""),
        database: env_or("PGBRIDGE_DATABASE", "postgres"),
        tls,
    })
}

// ---- message helpers

fn message(kind: u8, body: &[u8]) -> Vec<u8> {
    let mut m = Vec::with_capacity(body.len() + 5);
    m.push(kind);
    m.extend_from_slice(&((body.len() + 4) as i32).to_be_bytes());
    m.extend_from_slice(body);
    m
}

/// An ErrorResponse with severity FATAL, SQLSTATE `code` and `text`.
fn error_message(code: &str, text: &str) -> Vec<u8> {
    let mut b = Vec::new();
    for (k, v) in [(b'S', "FATAL"), (b'V', "FATAL"), (b'C', code), (b'M', text)] {
        b.push(k);
        b.extend_from_slice(v.as_bytes());
        b.push(0);
    }
    b.push(0);
    message(b'E', &b)
}

async fn read_typed<R: AsyncRead + Unpin>(r: &mut R) -> io::Result<(u8, Vec<u8>)> {
    let kind = r.read_u8().await?;
    let len = r.read_i32().await?;
    if len < 4 || len as usize - 4 > MAX_MESSAGE {
        return Err(io::Error::new(io::ErrorKind::InvalidData, "message length out of range"));
    }
    let mut body = vec![0u8; len as usize - 4];
    r.read_exact(&mut body).await?;
    Ok((kind, body))
}

/// A start-up packet (no type byte): its code and the rest.
async fn read_startup<R: AsyncRead + Unpin>(r: &mut R) -> io::Result<(i32, Vec<u8>)> {
    let len = r.read_i32().await?;
    if len < 8 || len as usize > MAX_STARTUP {
        return Err(io::Error::new(io::ErrorKind::InvalidData, "start-up length out of range"));
    }
    let code = r.read_i32().await?;
    let mut rest = vec![0u8; len as usize - 8];
    r.read_exact(&mut rest).await?;
    Ok((code, rest))
}

fn startup_packet(user: &str, database: &str) -> Vec<u8> {
    let mut b = Vec::new();
    b.extend_from_slice(&PROTOCOL_3.to_be_bytes());
    for (k, v) in [("user", user), ("database", database), ("application_name", "openwar-pgbridge"), ("client_encoding", "UTF8")] {
        b.extend_from_slice(k.as_bytes());
        b.push(0);
        b.extend_from_slice(v.as_bytes());
        b.push(0);
    }
    b.push(0);
    let mut m = ((b.len() + 4) as i32).to_be_bytes().to_vec();
    m.extend_from_slice(&b);
    m
}

/// Compares in time that depends only on the lengths.
fn same_secret(a: &[u8], b: &[u8]) -> bool {
    a.len() == b.len() && a.iter().zip(b).fold(0u8, |d, (x, y)| d | (x ^ y)) == 0
}

// ---- the client side (OkayScript)

/// Reads the client's start-up (refusing TLS and GSS politely, as the protocol allows) and checks the local password.
async fn accept_client(c: &mut TcpStream, cfg: &Config) -> Result<(), String> {
    loop {
        let (code, _) = read_startup(c).await.map_err(|e| format!("client start-up: {e}"))?;
        match code {
            SSL_REQUEST | GSSENC_REQUEST => {
                c.write_all(b"N").await.map_err(|e| e.to_string())?;
            }
            CANCEL_REQUEST => return Err("cancel requests are not relayed".into()),
            PROTOCOL_3 => break,
            other => {
                let _ = c.write_all(&error_message("08P01", "unsupported protocol version")).await;
                return Err(format!("protocol {other}"));
            }
        }
    }
    if !cfg.local_password.is_empty() {
        c.write_all(&message(b'R', &3i32.to_be_bytes())).await.map_err(|e| e.to_string())?;
        let (kind, body) = read_typed(c).await.map_err(|e| e.to_string())?;
        let given = body.strip_suffix(&[0]).unwrap_or(&body);
        if kind != b'p' || !same_secret(given, cfg.local_password.as_bytes()) {
            let _ = c.write_all(&error_message("28P01", "password authentication failed (bridge)")).await;
            return Err("wrong local password".into());
        }
    }
    Ok(())
}

// ---- the upstream side (Supabase)

trait Stream: AsyncRead + AsyncWrite + Unpin + Send {}
impl<T: AsyncRead + AsyncWrite + Unpin + Send> Stream for T {}

async fn connect_upstream(cfg: &Config) -> Result<Box<dyn Stream>, String> {
    let mut tcp = TcpStream::connect((cfg.upstream_host.as_str(), cfg.upstream_port))
        .await
        .map_err(|e| format!("connect {}:{}: {e}", cfg.upstream_host, cfg.upstream_port))?;
    tcp.set_nodelay(true).ok();
    let Some(tls) = &cfg.tls else {
        return Ok(Box::new(tcp));
    };
    let mut req = 8i32.to_be_bytes().to_vec();
    req.extend_from_slice(&SSL_REQUEST.to_be_bytes());
    tcp.write_all(&req).await.map_err(|e| e.to_string())?;
    let answer = tcp.read_u8().await.map_err(|e| e.to_string())?;
    if answer != b'S' {
        return Err("the database refused TLS".into());
    }
    let name = ServerName::try_from(cfg.upstream_host.clone()).map_err(|e| format!("server name: {e}"))?;
    let stream = tls.connect(name, tcp).await.map_err(|e| format!("TLS: {e}"))?;
    Ok(Box::new(stream))
}

/// Logs in upstream. On success the server's AuthenticationOk has been read; what follows (ParameterStatus,
/// BackendKeyData, ReadyForQuery) is left for the relay. An ErrorResponse from the server is returned as Err(bytes).
async fn login_upstream(u: &mut Box<dyn Stream>, cfg: &Config) -> Result<(), Result<Vec<u8>, String>> {
    u.write_all(&startup_packet(&cfg.user, &cfg.database)).await.map_err(|e| Err(e.to_string()))?;
    let mut scram: Option<ScramSha256> = None;
    loop {
        let (kind, body) = read_typed(u).await.map_err(|e| Err(format!("upstream: {e}")))?;
        if kind == b'E' {
            return Err(Ok(message(b'E', &body)));
        }
        if kind != b'R' || body.len() < 4 {
            return Err(Err(format!("unexpected upstream message {}", kind as char)));
        }
        let code = i32::from_be_bytes([body[0], body[1], body[2], body[3]]);
        let data = &body[4..];
        match code {
            0 => return Ok(()),
            3 => {
                let mut p = cfg.password.as_bytes().to_vec();
                p.push(0);
                u.write_all(&message(b'p', &p)).await.map_err(|e| Err(e.to_string()))?;
            }
            5 => {
                if data.len() < 4 {
                    return Err(Err("short MD5 salt".into()));
                }
                let salt = [data[0], data[1], data[2], data[3]];
                let mut p = md5_hash(cfg.user.as_bytes(), cfg.password.as_bytes(), salt).into_bytes();
                p.push(0);
                u.write_all(&message(b'p', &p)).await.map_err(|e| Err(e.to_string()))?;
            }
            10 => {
                let offers_scram = data.split(|b| *b == 0).any(|m| m == SCRAM_SHA_256.as_bytes());
                if !offers_scram {
                    return Err(Err("the server offers no SASL mechanism this bridge knows".into()));
                }
                let s = ScramSha256::new(cfg.password.as_bytes(), ChannelBinding::unsupported());
                let first = s.message().to_vec();
                scram = Some(s);
                let mut b = SCRAM_SHA_256.as_bytes().to_vec();
                b.push(0);
                b.extend_from_slice(&(first.len() as i32).to_be_bytes());
                b.extend_from_slice(&first);
                u.write_all(&message(b'p', &b)).await.map_err(|e| Err(e.to_string()))?;
            }
            11 => {
                let s = scram.as_mut().ok_or_else(|| Err("SASL continue before start".to_string()))?;
                s.update(data).map_err(|e| Err(format!("SCRAM: {e}")))?;
                let reply = s.message().to_vec();
                u.write_all(&message(b'p', &reply)).await.map_err(|e| Err(e.to_string()))?;
            }
            12 => {
                let s = scram.as_mut().ok_or_else(|| Err("SASL final before start".to_string()))?;
                s.finish(data).map_err(|e| Err(format!("SCRAM server proof: {e}")))?;
            }
            other => return Err(Err(format!("authentication method {other} is not supported"))),
        }
    }
}

async fn serve(mut client: TcpStream, cfg: Arc<Config>) {
    client.set_nodelay(true).ok();
    let peer = client.peer_addr().map(|a| a.to_string()).unwrap_or_default();
    if let Err(e) = accept_client(&mut client, &cfg).await {
        eprintln!("pgbridge: {peer}: {e}");
        return;
    }
    let mut up = match connect_upstream(&cfg).await {
        Ok(u) => u,
        Err(e) => {
            eprintln!("pgbridge: {e}");
            let _ = client.write_all(&error_message("08001", "the bridge cannot reach the database")).await;
            return;
        }
    };
    match login_upstream(&mut up, &cfg).await {
        Ok(()) => {}
        Err(Ok(server_error)) => {
            eprintln!("pgbridge: upstream refused the login");
            let _ = client.write_all(&server_error).await;
            return;
        }
        Err(Err(e)) => {
            eprintln!("pgbridge: {e}");
            let _ = client.write_all(&error_message("08001", "the bridge could not log in to the database")).await;
            return;
        }
    }
    if client.write_all(&message(b'R', &0i32.to_be_bytes())).await.is_err() {
        return;
    }
    let _ = tokio::io::copy_bidirectional(&mut client, &mut up).await;
}

#[tokio::main]
async fn main() {
    let cfg = match config() {
        Ok(c) => Arc::new(c),
        Err(e) => {
            eprintln!("openwar-pgbridge: {e}");
            std::process::exit(64);
        }
    };
    if !cfg.listen.ip().is_loopback() {
        eprintln!("openwar-pgbridge: warning: listening on {} (not loopback); the local side is not encrypted", cfg.listen);
    }
    let listener = match TcpListener::bind(cfg.listen).await {
        Ok(l) => l,
        Err(e) => {
            eprintln!("openwar-pgbridge: cannot listen on {}: {e}", cfg.listen);
            std::process::exit(1);
        }
    };
    eprintln!(
        "openwar-pgbridge: {} -> {}:{} ({})",
        cfg.listen,
        cfg.upstream_host,
        cfg.upstream_port,
        if cfg.tls.is_some() { "TLS" } else { "no TLS" }
    );
    loop {
        match listener.accept().await {
            Ok((c, _)) => {
                tokio::spawn(serve(c, cfg.clone()));
            }
            Err(e) => {
                eprintln!("openwar-pgbridge: accept: {e}");
                tokio::time::sleep(std::time::Duration::from_millis(50)).await;
            }
        }
    }
}
