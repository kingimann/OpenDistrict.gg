// Stock is fixed at construction. The saved state only records how those items are used.
globalThis.createLocker = function createLocker(W, owned = null) {
  const colors = {
    top: 'topColor', legs: 'legColor', shoes: 'shoeColor', gloves: 'gloveColor',
    hat: 'hatColor', glasses: 'lens', bag: 'bagColor'
  }
  const defaults = {body: 0, head: 1, hairColor: 0, skin: 0, beard: 0, beardColor: 0, cut: 0}
  const catalog = new Map(W.catalog.map(item => [item.id, item]))
  const stock = new Set()
  const past = [], future = []
  let current = {v: 1, profile: defaults, worn: {}, dyes: {}, wear: 0}

  function slotName(slot) {
    if (typeof slot !== 'string' || !Object.hasOwn(colors, slot))
      throw new Error('Choose a clothing or accessory slot.')
    return slot
  }

  function findItem(id) {
    const item = catalog.get(id)
    if (!item) throw new Error('This item is missing from the catalog.')
    return item
  }

  function ownedItem(id) {
    const item = findItem(id)
    if (!stock.has(id)) throw new Error('This item is not in your locker.')
    return item
  }

  if (owned === null) {
    for (const item of catalog.values()) if (Object.hasOwn(colors, item.slot)) stock.add(item.id)
  } else {
    if (!Array.isArray(owned)) throw new Error('Your locker needs a list of item IDs.')
    for (const id of owned) {
      slotName(findItem(id).slot)
      stock.add(id)
    }
  }

  // Reject incomplete or malformed saves before touching the current state or history.
  function record(value, label, keys) {
    const bad = () => { throw new Error('Invalid ' + label + ' data.') }
    if (!value || typeof value !== 'object' || Array.isArray(value)) bad()
    const proto = Object.getPrototypeOf(value)
    if (proto !== null && Object.getPrototypeOf(proto) !== null) bad()
    const names = Object.keys(value)
    if (names.length !== Reflect.ownKeys(value).length ||
        names.some(k => !('value' in Object.getOwnPropertyDescriptor(value, k)))) bad()
    if (keys && (names.length !== keys.length || keys.some(k => !Object.hasOwn(value, k)))) bad()
    return {...value}
  }

  function range(n, max, label) {
    if (!Number.isInteger(n) || n < 0 || n > max)
      throw new Error(label + ' must be a whole number from 0 to ' + max + '.')
    return n
  }

  function checkedProfile(value) {
    const p = record(value, 'profile', Object.keys(defaults))
    range(p.body, 1, 'Body')
    if (![1, 2, 4, 5].includes(p.head)) throw new Error('Choose head 1, 2, 4 or 5.')
    range(p.skin, 8, 'Skin tone')
    range(p.hairColor, 17, 'Hair color')
    range(p.beard, 9, 'Beard style')
    range(p.beardColor, 17, 'Beard color')
    range(p.cut, 4, 'Haircut')
    if (p.cut && (p.body !== 0 || p.head !== 1))
      throw new Error('These haircuts require body 0 and head 1. Reset the haircut first.')
    return p
  }

  function checkedDye(slot, n) {
    return slot === 'glasses' ? range(n, 4, 'Lens tint') : range(n, 20, 'Dye')
  }

  function same(a, b) {
    const keys = Object.keys(a)
    return keys.length === Object.keys(b).length && keys.every(k => a[k] === b[k])
  }

  // Stored snapshots share unchanged records. Every edit replaces the records it changes.
  function commit(changes) {
    const next = {...current, ...changes}
    if (next.wear === current.wear && same(next.profile, current.profile) &&
        same(next.worn, current.worn) && same(next.dyes, current.dyes)) return false
    past.push(current)
    current = next
    future.length = 0
    return true
  }

  function travel(from, to) {
    if (!from.length) return false
    to.push(current)
    current = from.pop()
    return true
  }

  function load(value) {
    const saved = record(value, 'locker', ['v', 'profile', 'worn', 'dyes', 'wear'])
    if (saved.v !== 1) throw new Error('This locker save version is unsupported.')
    const profile = checkedProfile(saved.profile)
    const worn = record(saved.worn, 'equipment')
    for (const [slot, id] of Object.entries(worn)) {
      if (slotName(slot) !== ownedItem(id).slot) throw new Error('An item is in the wrong slot.')
    }
    const dyes = record(saved.dyes, 'dye')
    for (const [id, n] of Object.entries(dyes)) checkedDye(ownedItem(id).slot, n)
    return commit({profile, worn, dyes, wear: range(saved.wear, 3, 'Wear')})
  }

  function outfit(ids) {
    if (!Array.isArray(ids)) throw new Error('An outfit needs a list of item IDs.')
    const worn = {}
    for (const id of ids) {
      const {slot} = findItem(id)
      if (['head', 'hair', 'taser', 'cuffs'].includes(slot)) continue
      ownedItem(id)
      if (Object.hasOwn(worn, slot)) throw new Error('The outfit has two items for ' + slot + '.')
      worn[slot] = id
    }
    return commit({worn})
  }

  function look() {
    const {profile, worn, dyes, wear} = current
    // Wardrobe.basics explicitly disables automatic shoes, hats and gloves.
    const result = {...W.basics(profile.body), ...profile, wear}
    for (const [slot, id] of Object.entries(worn)) {
      Object.assign(result, catalog.get(id).values)
      if (Object.hasOwn(dyes, id)) result[colors[slot]] = dyes[id]
    }
    return W.clean(result)
  }

  return {
    all: () => [...stock],
    available: () => [...stock].filter(id => current.worn[catalog.get(id).slot] !== id),
    state: () => ({v: 1, profile: {...current.profile}, worn: {...current.worn},
                  dyes: {...current.dyes}, wear: current.wear}),
    load, look, outfit,
    equip(id) { return commit({worn: {...current.worn, [ownedItem(id).slot]: id}}) },
    remove(slot) {
      const worn = {...current.worn}
      delete worn[slotName(slot)]
      return commit({worn})
    },
    clear: () => commit({worn: {}}),
    profile: fields => commit({profile: checkedProfile({...current.profile, ...record(fields, 'profile')})}),
    dye(id, n) {
      const {slot} = ownedItem(id)
      const dyes = {...current.dyes}
      if (n === null) delete dyes[id]
      else dyes[id] = checkedDye(slot, n)
      return commit({dyes})
    },
    wear: n => commit({wear: range(n, 3, 'Wear')}),
    canUndo: () => past.length > 0,
    canRedo: () => future.length > 0,
    undo: () => travel(past, future),
    redo: () => travel(future, past)
  }
};
