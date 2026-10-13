// Finds dead ends in a Clavis key: sets of two or more remaining taxa where the player has no
// question left to ask (a question that only narrows them down still leaves a dead end when it is
// answered with a value they all can have). The same check as tools/dead_ends.py in the pipeline.
//
// The player only asks a character when every remaining taxon has data for it, its logical
// premise holds for all of them, some answer would exclude some of them but not all, and it has
// not been answered yet. Users can also remove taxa by hand, so any combination of taxa can
// remain, after any answers that keep all of them. A taxon without data for a character
// therefore hides that character for every combination it is part of.
//
// The search is exact: it starts from every pair of taxa and only adds taxa that hide a question
// that could still be asked, until nothing is left to ask. Every dead end contains a pair and is
// reached this way, so none is missed, without trying every combination. Only the smallest are
// reported. A dead end is fixable when some of its taxa lack data on a character others have.

const titleOf = (o, languages) => {
  const t = o.title || o.label
  if (typeof t === "string") return t
  if (t) {
    for (const l of languages) if (t[l]) return t[l]
    const first = Object.values(t)[0]
    if (first) return first
  }
  return o.scientificName || o.id
}

const nameOf = (taxon, languages) =>
  taxon.scientificName ||
  (taxon.label && (languages.map((l) => taxon.label[l]).find(Boolean) || Object.values(taxon.label)[0])) ||
  taxon.id

const isRange = (v) => Array.isArray(v) && v.length === 2 && v.every((x) => typeof x === "number")
const lo = (r) => Math.min(r[0], r[1])
const hi = (r) => Math.max(r[0], r[1])

// vals: list of [value, frequency] for one taxon and one character. For a measurement only the
// ranges count: a taxon is excluded when the value lies outside every one of them (as the player does)
const positiveRanges = (vals) => vals.filter(([v]) => isRange(v)).map(([v]) => v)

const conflicts = (value, vals) => {
  const ranges = positiveRanges(vals)
  return ranges.length > 0 && !ranges.some((v) => value >= lo(v) && value <= hi(v))
}

const testPoints = (ranges) => {
  const bounds = [...new Set(ranges.flatMap((r) => [r[0], r[1]]))].sort((a, b) => a - b)
  const mids = bounds.slice(1).map((b, i) => (bounds[i] + b) / 2)
  return { bounds, mids }
}

export const findDeadEnds = (clavis, maxNodes = 200000) => {
  const languages = clavis.language || []

  // taxa that can be a result (leaves, or end points), with the statements that apply to them:
  // their own and their ancestors', the nearest one winning per character
  const ends = []
  const parent = {}
  const taxa = {}
  const walk = (ts, p, belowEnd) =>
    (ts || []).forEach((t) => {
      taxa[t.id] = t
      parent[t.id] = p
      const kids = t.children || []
      if (!belowEnd && (t.isEndPoint || !kids.length)) ends.push(t.id)
      walk(kids, t.id, belowEnd || !!t.isEndPoint)
    })
  walk(clavis.taxa)

  const own = {}
  clavis.statements.forEach((s) => {
    own[s.taxon] = own[s.taxon] || {}
    own[s.taxon][s.character] = own[s.taxon][s.character] || []
    own[s.taxon][s.character].push([s.value, s.frequency === undefined ? 1 : s.frequency])
  })
  const eff = {}
  ends.forEach((t) => {
    const chain = []
    for (let x = t; x; x = parent[x]) chain.unshift(x)
    const e = {}
    chain.forEach((a) => Object.entries(own[a] || {}).forEach(([c, vals]) => (e[c] = vals)))
    eff[t] = e
  })

  const n = ends.length
  const chars = clavis.characters
  const numeric = new Set(chars.filter((c) => c.type === "numerical").map((c) => c.id))
  const states = {}
  const stateChar = {}
  chars.forEach((c) => {
    states[c.id] = (c.states || []).map((s) => s.id)
    states[c.id].forEach((s) => (stateChar[s] = c.id))
  })
  const freq = (vals, s) => {
    const hit = vals.find(([v]) => v === s)
    return hit ? hit[1] : 0 // a state without a statement is implied 0 for a scored taxon
  }

  const splits = (cid, a, b) => {
    if (numeric.has(cid)) {
      const { bounds, mids } = testPoints([...a, ...b].filter(([v]) => isRange(v)).map(([v]) => v))
      if (!bounds.length) return false
      return [...bounds, ...mids, bounds[0] - 1, bounds[bounds.length - 1] + 1].some((p) => conflicts(p, a) !== conflicts(p, b))
    }
    return states[cid].some((s) => {
      const fa = freq(a, s)
      const fb = freq(b, s)
      return fa > 0 !== fb > 0 || (fa === 1) !== (fb === 1)
    })
  }

  const separates = (cid, a, b) => {
    if (numeric.has(cid)) {
      const ra = positiveRanges(a)
      const rb = positiveRanges(b)
      if (!ra.length || !rb.length) return false
      const [loA, hiA] = [Math.min(...ra.map(lo)), Math.max(...ra.map(hi))]
      const [loB, hiB] = [Math.min(...rb.map(lo)), Math.max(...rb.map(hi))]
      return hiA < loB || hiB < loA
    }
    const pa = new Set(a.filter(([, f]) => f > 0).map(([v]) => v))
    const pb = b.filter(([, f]) => f > 0).map(([v]) => v)
    return pa.size > 0 && pb.length > 0 && !pb.some((v) => pa.has(v))
  }

  // coverage as a set of taxon indices, and the pairs each character splits and separates
  const cover = {}
  const split = {}
  const sep = {}
  const key = (i, j) => i * n + j
  chars.forEach((c) => {
    cover[c.id] = new Set()
    split[c.id] = new Set()
    sep[c.id] = new Set()
    ends.forEach((t, i) => eff[t][c.id] && cover[c.id].add(i))
    for (let i = 0; i < n; i++) {
      const a = eff[ends[i]][c.id]
      if (!a) continue
      for (let j = i + 1; j < n; j++) {
        const b = eff[ends[j]][c.id]
        if (!b) continue
        if (splits(c.id, a, b)) split[c.id].add(key(i, j))
        if (separates(c.id, a, b)) sep[c.id].add(key(i, j))
      }
    }
  })

  // logical premises, evaluated like the player does without answers
  const stateTrue = (sid, members) =>
    members.every((t) => {
      const vals = eff[t][stateChar[sid]]
      return !vals || freq(vals, sid) === 1
    })
  const compare = (cid, op, number, members) => {
    const ranges = members.flatMap((t) => positiveRanges(eff[t][cid] || []))
    if (!ranges.length) return false
    const test = { "<": (x) => x < number, ">": (x) => x > number, "<=": (x) => x <= number, ">=": (x) => x >= number }[op] || ((x) => x === number)
    return test(Math.min(...ranges.map(lo))) && test(Math.max(...ranges.map(hi)))
  }
  const premiseTokens = {}
  chars.forEach((c) => {
    premiseTokens[c.id] = typeof c.logicalPremise === "string" && c.logicalPremise
      ? c.logicalPremise.match(/&&|\|\||<=|>=|==|[<>=!()]|[a-z0-9_:.]+/g) || []
      : null
  })
  const premiseHolds = (cid, members) => {
    const tokens = premiseTokens[cid]
    if (!tokens) return true
    let pos = 0
    const pOr = () => {
      let r = pAnd()
      while (tokens[pos] === "||") { pos++; r = pAnd() || r }
      return r
    }
    const pAnd = () => {
      let r = pUnary()
      while (tokens[pos] === "&&") { pos++; r = pUnary() && r }
      return r
    }
    const pUnary = () => {
      if (tokens[pos] === "!") { pos++; return !pUnary() }
      if (tokens[pos] === "(") { pos++; const r = pOr(); pos++; return r }
      const id = tokens[pos++]
      if (["<", ">", "<=", ">=", "=", "=="].includes(tokens[pos])) {
        const op = tokens[pos++]
        return compare(id, op, parseFloat(tokens[pos++]), members)
      }
      return stateTrue(id, members)
    }
    try {
      return pOr()
    } catch (e) {
      return true
    }
  }

  // whether a character can already have been answered with a value all of these taxa can have
  const answerableByAll = (cid, members) => {
    const vals = members.map((t) => eff[t][cid])
    if (numeric.has(cid)) {
      const { bounds, mids } = testPoints(vals.flatMap((v) => v.filter(([r]) => isRange(r)).map(([r]) => r)))
      return [...bounds, ...mids].some((p) => !vals.some((v) => conflicts(p, v)))
    }
    return states[cid].some((s) => vals.every((v) => freq(v, s) > 0))
  }

  const askable = (cid, idx) => {
    if (!idx.every((i) => cover[cid].has(i))) return false
    let any = false
    for (let x = 0; x < idx.length && !any; x++)
      for (let y = x + 1; y < idx.length && !any; y++) any = split[cid].has(key(idx[x], idx[y]))
    if (!any) return false
    const members = idx.map((i) => ends[i])
    if (answerableByAll(cid, members)) return false
    return premiseHolds(cid, members)
  }

  // Which taxa can be in a dead end together. Two taxa separated by a character without a premise
  // need a taxon without data for it in the same dead end (no answer keeps both, so it is never
  // used up); when every such taxon is barred from being with one of the two, they are barred too.
  // Repeated until nothing changes: a sound filter, so the search stays exact.
  const compat = ends.map((_, i) => new Set(ends.map((_, j) => j).filter((j) => j !== i)))
  const byPair = {}
  chars.forEach((c) => {
    if (premiseTokens[c.id]) return
    sep[c.id].forEach((k) => {
      byPair[k] = byPair[k] || []
      byPair[k].push(ends.map((_, x) => x).filter((x) => !cover[c.id].has(x)))
    })
  })
  for (let changed = true; changed; ) {
    changed = false
    Object.entries(byPair).forEach(([k, blockerLists]) => {
      const i = Math.floor(k / n)
      const j = k % n
      if (!compat[i].has(j)) return
      if (blockerLists.some((b) => !b.some((x) => compat[i].has(x) && compat[j].has(x)))) {
        compat[i].delete(j)
        compat[j].delete(i)
        changed = true
      }
    })
  }

  // breadth first from every pair, so the first dead ends found are the smallest
  const queue = []
  for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) if (compat[i].has(j)) queue.push([i, j])
  const seen = new Set()
  const dead = []
  let nodes = 0
  let complete = true
  for (let head = 0; head < queue.length; head++) {
    const idx = queue[head]
    const id = idx.join(",")
    if (seen.has(id) || dead.some((d) => d.every((i) => idx.includes(i)))) continue
    seen.add(id)
    if (++nodes > maxNodes) { complete = false; break }
    const live = chars.map((c) => c.id).filter((cid) => askable(cid, idx))
    if (!live.length) { dead.push(idx); continue }
    // a question that can be asked has to be hidden by a taxon added: one without data for it,
    // or one that breaks its premise. Branch on the question with the fewest such taxa.
    let best = null
    for (const cid of live) {
      const blockers = []
      for (let x = 0; x < n; x++) {
        if (idx.includes(x) || !idx.every((i) => compat[i].has(x))) continue
        if (!cover[cid].has(x) || !premiseHolds(cid, [...idx, x].map((i) => ends[i]))) blockers.push(x)
      }
      if (!best || blockers.length < best.length) best = blockers
      if (!blockers.length) break
    }
    best.forEach((x) => queue.push([...idx, x].sort((a, b) => a - b)))
  }

  // report: per dead end the characters that separate its taxa but are hidden, and over all dead
  // ends which characters (and for which taxa) would open the most
  const names = ends.map((t) => nameOf(taxa[t], languages))
  const charScore = {}
  const cellScore = {}
  const deadEnds = dead
    .sort((a, b) => a.length - b.length)
    .map((idx) => {
      const sepPairs = []
      for (let x = 0; x < idx.length; x++)
        for (let y = x + 1; y < idx.length; y++)
          if (chars.some((c) => sep[c.id].has(key(idx[x], idx[y])))) sepPairs.push([names[idx[x]], names[idx[y]]])
      // characters some taxa here have data for and others have not: filling the gaps could give
      // the player another question, one that separates or one that narrows down
      const fixes = chars
        .filter((c) => idx.some((i) => cover[c.id].has(i)) && idx.some((i) => !cover[c.id].has(i)))
        .map((c) => {
          const missing = idx.filter((i) => !cover[c.id].has(i))
          if (missing.length) {
            charScore[c.id] = (charScore[c.id] || 0) + 1
            missing.forEach((i) => {
              cellScore[c.id] = cellScore[c.id] || {}
              cellScore[c.id][i] = (cellScore[c.id][i] || 0) + 1
            })
          }
          return {
            title: titleOf(c, languages),
            missing: missing.map((i) => names[i]),
            premise: !premiseHolds(c.id, idx.map((i) => ends[i])),
          }
        })
        .sort((a, b) => a.missing.length - b.missing.length)
      return { taxa: idx.map((i) => names[i]), separablePairs: sepPairs, fixes, fixable: fixes.length > 0 }
    })

  const suggestions = Object.entries(charScore)
    .sort((a, b) => b[1] - a[1])
    .map(([cid, count]) => ({
      title: titleOf(chars.find((c) => c.id === cid), languages),
      taxaWithData: cover[cid].size,
      taxa: n,
      deadEnds: count,
      addDataFor: Object.entries(cellScore[cid])
        .sort((a, b) => b[1] - a[1])
        .map(([i, c]) => ({ taxon: names[i], deadEnds: c })),
    }))

  // pairs no character separates (their possible values overlap on every character both have)
  const inseparable = []
  for (let i = 0; i < n; i++)
    for (let j = i + 1; j < n; j++)
      if (!chars.some((c) => sep[c.id].has(key(i, j)))) inseparable.push([names[i], names[j]])

  return { taxa: n, complete, deadEnds, suggestions, inseparable }
}
