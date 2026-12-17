// Generated from OkayScript types by okay.json.typescript. Do not edit; change the OkayScript types.
export interface ErrorReply {
  error: string;
}
export interface Credentials {
  username: string;
  password: string;
}
export interface Player {
  id: number;
  username: string;
  cash: number;
  dirtyCash: number;
  bank: number;
  level: number;
  xp: number;
  reputation: number;
  isAdmin: boolean;
  protectedUntil: string | null;
  homeRegion: number | null;
  properties: number;
  incomePerHour: number;
  netWorth: number;
  channel: string;
  guest: boolean;
  cashCap: number | null;
  levelCap: number | null;
  guestExpiresAt: string | null;
}
export interface TokenReply {
  token: string;
  player: Player;
}
export interface OkReply {
  ok: boolean;
}
export interface PersonRef {
  id: number;
  username: string;
}
export interface Property {
  id: number;
  code: string;
  osm: string;
  region: number;
  category: string;
  categoryLabel: string;
  name: string | null;
  street: string | null;
  housenumber: string | null;
  areaM2: number;
  levels: number;
  lon: number;
  lat: number;
  block: string;
  neighbourhood: string;
  district: string;
  owner: PersonRef | null;
  mine: boolean;
  security: number;
  condition: number;
  upgradeLevel: number;
  maxUpgrade: number;
  minLevel: number;
  value: number;
  incomePerHour: number;
  expensesPerHour: number;
  storage: number;
  influence: number;
  upgradeCost: number | null;
  acquiredAt: string | null;
  lastPrice: number | null;
}
export interface ActionReply {
  ok: boolean;
  amount: number;
  property: Property;
  player: Player;
}
export interface OwnedProperty {
  id: number;
  name: string | null;
  street: string | null;
  housenumber: string | null;
  category: string;
  value: number;
  netPerHour: number;
  upgradeLevel: number;
  condition: number;
  lon: number;
  lat: number;
}
export interface LedgerEntry {
  id: number;
  amount: number;
  balance: number;
  kind: string;
  ref: number | null;
  at: string;
}
export interface Region {
  id: number;
  slug: string;
  name: string;
  country: string;
  bbox: number[];
  properties: number;
}
export interface SearchHit {
  kind: string;
  id: number;
  label: string | null;
  lon: number;
  lat: number;
}
export interface LeaderRow {
  id: number;
  username: string;
  level: number;
  cash: number;
  netWorth: number;
  properties: number;
}
export interface BuildingShape {
  id: number;
  c: string;
  o: number | null;
  m: boolean;
  n: string | null;
  v: number;
  l: number;
  k: number | null;
  x: string | null;
  rings: number[][];
}
export interface MapBuildings {
  truncated: boolean;
  extent: number;
  buildings: BuildingShape[];
}
export interface RoadShape {
  id: number;
  k: string;
  n: string | null;
  o: number;
  line: number[];
}
export interface MapRoads {
  extent: number;
  roads: RoadShape[];
}
export interface AreaShape {
  id: number;
  k: string;
  n: string | null;
  rings: number[][];
}
export interface MapAreas {
  extent: number;
  areas: AreaShape[];
}
export interface TileState {
  z: number;
  x: number;
  y: number;
  state: string;
}
export interface MapTiles {
  tiles: TileState[];
}
export interface TileLoaded {
  z: number;
  x: number;
  y: number;
}
export interface GameEvent {
  id: number;
  kind: string;
  region: number | null;
  player: number | null;
  payload: unknown;
  at: string;
}
export interface OwnerChange {
  id: number;
  owner: number | null;
}
export interface StreamHello {
  player: number;
  after: number;
}
export interface TravelHome {
  id: number;
  label: string;
  lon: number;
  lat: number;
  rentPerHour: number | null;
  owed: number;
  freeReturnAt: string | null;
}
export interface TravelJob {
  id: number;
  property: number;
  label: string;
  pay: number;
  startedAt: string;
  doneAt: string;
}
export interface StartCity {
  id: number;
  name: string;
  admin1: string | null;
  country: string;
  lon: number;
  lat: number;
}
export interface RentOffer {
  tier: string;
  label: string;
  rentPerHour: number;
  home: boolean;
  blocked: string | null;
}
export interface JobOffer {
  label: string;
  pay: number;
  seconds: number;
  xp: number;
  blocked: string | null;
}
export interface PlaceOffer {
  id: number;
  rent: RentOffer | null;
  job: JobOffer | null;
}
export interface StreetContact {
  ped: string;
  name: string;
  mood: string;
  rel: number;
  recruited: boolean;
}
export interface StreetPlace {
  kind: string;
  label: string;
  lon: number;
  lat: number;
  property: number;
}
export interface StreetTask {
  id: number;
  kind: string;
  label: string;
  lon: number;
  lat: number;
  pay: number;
  expiresAt: string;
  game: string;
  level: string;
}
export interface StreetReply {
  action: string;
  contact: StreetContact;
  line: string | null;
  hint: StreetPlace | null;
  place: StreetPlace | null;
  task: StreetTask | null;
  cash: number;
  reputation: number;
  wanted: number;
}
export interface StreetChallenge {
  id: string;
  kind: string;
  difficulty: number;
  timeMs: number;
  taps: number;
  windows: number[][];
  moves: string[];
  showMs: number;
  expiresAt: string;
  contact: StreetContact;
}
export interface StreetOutcome {
  dirtyCash: number;
  success: boolean;
  kind: string;
  loot: number;
  line: string;
  wanted: number;
  caught: boolean;
  fine: number;
  jailedUntil: string | null;
  cash: number;
  skill: number;
  container: number | null;
}
export interface StreetReport {
  id: number;
  ped: string | null;
  lon: number;
  lat: number;
  reason: string;
  dueAt: string;
}
export interface PoliceUnit {
  id: number;
  kind: string;
  name: string;
  state: string;
  route: number[];
  departAt: string;
  arriveAt: string;
}
export interface PoliceStop {
  unit: number;
  officer: string;
  bribe: number;
  until: string;
}
export interface StreetStatus {
  wanted: number;
  jailedUntil: string | null;
  skill: number;
  task: StreetTask | null;
  contacts: StreetContact[];
  notoriety: number;
  report: StreetReport | null;
  police: string | null;
  units: PoliceUnit[];
  now: string;
  stopped: PoliceStop | null;
}
export interface StreetGang {
  id: string;
  name: string;
  colour: string;
}
export interface StreetGangTurf {
  id: string;
  name: string;
  colour: string;
  turf: number[][];
}
export interface StreetGangs {
  area: string;
  gangs: StreetGangTurf[];
}
export interface StreetLook {
  occupation: string;
  ageRange: string;
  doing: string;
  wealth: string;
  carrying: string[];
  alertness: string;
  reaction: string;
  gang: StreetGang | null;
  risk: string;
  reward: string;
  recognises: boolean;
  contact: StreetContact;
}
export interface Place {
  id: number;
  kind: string;
  name: string;
  lon: number;
  lat: number;
  opens: number;
  closes: number;
  open: boolean;
}
export interface Places {
  places: Place[];
}
export interface PlaceNearest {
  id: number;
  kind: string;
  name: string;
  lon: number;
  lat: number;
  opens: number;
  closes: number;
  open: boolean;
  metres: number;
}
export interface PlaceKind {
  code: string;
  label: string;
  colour: string;
  opens: number;
  closes: number;
  hidden: boolean;
}
export interface PlaceKinds {
  kinds: PlaceKind[];
}
export interface PlaceUse {
  line: string;
  cash: number;
  bank: number;
  task: StreetTask | null;
}
export interface ItemKind {
  code: string;
  label: string;
  icon: string;
  weightG: number;
  stackMax: number;
  equip: string | null;
  pockets: number;
  carryG: number;
  price: number;
  use: string | null;
  restore: number;
  hunger: number;
  thirst: number;
  health: number;
}
export interface ItemKinds {
  kinds: ItemKind[];
}
export interface InvItem {
  slot: number;
  kind: string;
  qty: number;
  price: number | null;
  w: number;
  h: number;
  rot: boolean;
  cond: number;
  look: string | null;
  name: string | null;
  rarity: number | null;
}
export interface InvSection {
  offset: number;
  cols: number;
  rows: number;
  equip: string | null;
  label: string;
}
export interface StoreDeal {
  kind: string;
  label: string;
  off: number;
}
export interface StoreInfo {
  tier: string;
  tierLabel: string;
  blurb: string;
  priceLevel: number;
  buyback: number;
  deal: StoreDeal | null;
}
export interface Inventory {
  id: number;
  kind: string;
  label: string;
  slots: number;
  carryG: number | null;
  weightG: number;
  speed: number | null;
  items: InvItem[];
  sections: InvSection[];
  store: StoreInfo | null;
}
export interface Vitals {
  health: number;
  hunger: number;
  thirst: number;
  healthMax: number;
  starving: boolean;
  parched: boolean;
  healing: boolean;
}
export interface InvView {
  me: Inventory;
  other: Inventory | null;
  line: string | null;
  cash: number;
  dirtyCash: number;
  energy: number;
  energySpeed: number;
  vitals: Vitals;
  walkSpeed: number;
}
export interface InvContainer {
  id: number;
  kind: string;
  label: string;
  lon: number;
  lat: number;
  expiresAt: string;
}
export interface InvNear {
  containers: InvContainer[];
}
export interface PoliceAnswer {
  line: string;
  cash: number;
  wanted: number;
  jailedUntil: string | null;
}
export interface PropertyBills {
  id: number;
  lines: unknown;
  perHour: number;
  owed: number;
  overdueSince: string | null;
  cutoffAt: string | null;
  lienAt: string | null;
  seizeAt: string | null;
  utilitiesOff: boolean;
  lien: boolean;
  insured: boolean;
  condition: number;
  worksUntil: string | null;
  repairCost: number;
  renovateCost: number;
}
export interface BlockTile {
  t: string;
  box: number[];
  d: unknown;
}
export interface MapBlock {
  tiles: BlockTile[];
}
export interface Trip {
  id: number;
  mode: string;
  route: number[];
  lengthM: number;
  departAt: string;
  arriveAt: string;
  cost: number;
  toLabel: string;
  toProperty: number | null;
}
export interface TravelState {
  loc: number[] | null;
  trip: Trip | null;
  home: TravelHome | null;
  job: TravelJob | null;
  now: string;
}
export interface TravelMode {
  mode: string;
  label: string;
  speedMps: number;
  minSeconds: number;
  baseCost: number;
  perKmCost: number;
  maxKm: number;
  available: boolean;
  reason: string | null;
}
export interface Inspection {
  id: number;
  condition: number;
  security: number;
  storage: number;
  upkeepPerHour: number;
  notes: string[];
}
export interface ErrandParcel {
  parcel: string;
  doors: string[];
}
export interface ErrandShelf {
  list: string[];
  shelf: string[];
  showMs: number;
}
export interface ErrandPipes {
  n: number;
  pieces: string;
  turns: number[];
  entry: number;
  exit: number;
}
export interface ErrandZone {
  phase: number;
  lo: number;
  hi: number;
}
export interface ErrandTiming {
  rounds: ErrandZone[];
  periodMs: number;
  gapMs: number;
  firstMs: number;
}
export interface ErrandSort {
  trays: string[];
  papers: string[];
}
export interface ErrandResult {
  success: boolean;
  game: string;
  score: number;
  pay: number;
  line: string;
  cash: number;
  skill: number;
}
export interface ErrandGame {
  id: string;
  game: string;
  kind: string;
  label: string;
  difficulty: number;
  level: string;
  pay: number;
  timeMs: number;
  elapsedMs: number;
  expiresAt: string;
  parcels: ErrandParcel[] | null;
  shelf: ErrandShelf | null;
  pipes: ErrandPipes | null;
  timing: ErrandTiming | null;
  sort: ErrandSort | null;
  result: ErrandResult | null;
}
export interface PhoneModel {
  tier: number;
  code: string;
  name: string;
  blurb: string;
  price: number;
  apps: string[];
  hours: number;
  weightG: number;
}
export interface PhoneState {
  id: number;
  tier: number;
  code: string;
  name: string;
  number: string;
  state: string;
  battery: number;
  charging: boolean;
  condition: number;
  apps: string[];
  unread: number;
}
export interface PhoneStatus {
  phone: PhoneState | null;
  gone: string | null;
  models: PhoneModel[];
}
export interface PhoneBought {
  phone: PhoneState;
  paid: number;
  credit: number;
  cash: number;
}
export interface PhoneCharged {
  phone: PhoneState;
}
export interface PhoneItem {
  id: string;
  title: string;
  sub: string;
  value: string | null;
  lon: number | null;
  lat: number | null;
  unread: boolean;
}
export interface PhoneReply {
  app: string;
  line: string | null;
  items: PhoneItem[];
  places: PhoneItem[];
  phone: PhoneState;
}
export interface SocialPerson {
  id: number;
  name: string;
  level: number;
  online: boolean;
  lastSeen: string;
  area: string | null;
}
export interface Friend {
  id: number;
  name: string;
  level: number;
  online: boolean;
  lastSeen: string;
  area: string | null;
  unread: number;
}
export interface FriendRequest {
  id: number;
  name: string;
  level: number;
  at: string;
}
export interface FriendsList {
  friends: Friend[];
  incoming: FriendRequest[];
  outgoing: FriendRequest[];
  blocked: FriendRequest[];
  shareLocation: boolean;
  unread: number;
  line: string | null;
}
export interface FriendProfile {
  id: number;
  name: string;
  level: number;
  online: boolean;
  lastSeen: string;
  area: string | null;
  properties: number;
  notoriety: string;
  mutual: number;
  friend: boolean;
  requested: boolean;
  blocked: boolean;
  guest: boolean;
}
export interface DirectMessage {
  id: number;
  mine: boolean;
  body: string;
  at: string;
}
export interface FriendThread {
  friend: SocialPerson;
  messages: DirectMessage[];
  canSend: boolean;
}
export interface PartyMember {
  id: number;
  name: string;
  level: number;
  online: boolean;
  lon: number | null;
  lat: number | null;
  leader: boolean;
}
export interface PartyWaypoint {
  lon: number;
  lat: number;
  label: string | null;
  by: string | null;
}
export interface PartyInvited {
  id: number;
  name: string;
}
export interface PartyChatLine {
  id: number;
  name: string;
  mine: boolean;
  body: string;
  at: string;
}
export interface Party {
  id: number;
  leader: number;
  max: number;
  members: PartyMember[];
  waypoint: PartyWaypoint | null;
  invited: PartyInvited[];
  chat: PartyChatLine[];
}
export interface PartyInvite {
  party: number;
  from: string;
  members: number;
  expiresAt: string;
}
export interface PartyBonus {
  nearby: number;
  metres: number;
  reward: number;
  success: number;
  perMember: number;
  max: number;
}
export interface PartyStatus {
  party: Party | null;
  invites: PartyInvite[];
  line: string | null;
  cash: number;
  bonus: PartyBonus | null;
  giftable: number;
}
export interface TrainingStat {
  stat: string;
  label: string;
  group: string;
  effect: string;
  level: number;
  xp: number;
  levelXp: number;
  nextXp: number;
  bonus: number;
}
export interface TrainingSession {
  id: number;
  stat: string;
  place: string;
  intensity: string;
  xp: number;
  startedAt: string;
  endsAt: string;
  pushed: number | null;
}
export interface TrainingDone {
  stat: string;
  xp: number;
  level: number;
  levelUp: boolean;
}
export interface TrainingIntensity {
  code: string;
  label: string;
  energy: number;
  minutes: number;
  xp: number;
}
export interface TrainingPlace {
  id: number;
  kind: string;
  name: string;
  stats: string[];
  fee: number;
  usualFee: number;
  equipment: number;
  trainer: boolean;
  open: boolean;
  mine: boolean;
  income: number | null;
  upgradeCost: number | null;
}
export interface TrainingHome {
  stats: string[];
  kit: string[] | null;
}
export interface PlaceNear {
  id: number;
  kind: string;
  name: string;
  lon: number;
  lat: number;
  opens: number;
  closes: number;
  open: boolean;
  label: string;
  metres: number;
}
export interface TrainingNearest {
  physical: PlaceNear | null;
  mental: PlaceNear | null;
}
export interface TrainingStatus {
  energy: number;
  energyMax: number;
  regenPerHour: number;
  stats: TrainingStat[];
  session: TrainingSession | null;
  finished: TrainingDone | null;
  intensities: TrainingIntensity[];
  places: TrainingPlace[];
  home: TrainingHome | null;
  line: string | null;
  nearest: TrainingNearest;
}
