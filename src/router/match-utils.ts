import { TProstoParamsType, TProstoRouterPathBuilder } from '..'
import CodeString from '../code'
import { DEFAULT_PARAM_REGEX } from '../parser'
import {
    EPathSegmentType,
    TParsedSegment,
    TParsedSegmentParametric,
} from '../parser/p-types'
import { safeDecodeURIComponent } from '../utils/decode'
import { escapeRegex } from '../utils/regex'
import {
    TProstoBucketMatchFunc,
    TProstoRoute,
    TProstoRouteMatchFunc,
} from './router.types'

/** A route's regex source (no anchors) and where its captures land. */
export interface TFullMatchRegex {
    regex: string
    /** param name → indexes of its capture groups, in path order */
    paramGroups: Map<string, number[]>
    /** index of the first group after this regex */
    nextGroup: number
}

/**
 * Path segment (the text between two slashes) whose first param is
 * `segments[from]`.
 */
interface TPathSegment {
    /** index of the segment that ends it, `segments.length` for the last one */
    end: number
    /** static text that a match must have between its last param and its end */
    suffix: string
    /** its params are matched as an atomic group */
    atomic: boolean
    /**
     * index of the `-` between its mandatory params and the first optional one
     * (`/:from-:to?`), 0 when there is none
     */
    dash: number
}

function scanPathSegment(
    segments: TParsedSegment[],
    from: number,
): TPathSegment {
    let params = 0
    let allDefault = true
    let optional = false
    let suffix = ''
    let dash = 0
    let end = from
    for (; end < segments.length; end++) {
        const segment = segments[end]
        if (segment.type === EPathSegmentType.STATIC) {
            const slash = segment.value.indexOf('/')
            suffix = slash >= 0 ? segment.value.slice(0, slash) : segment.value
            if (slash >= 0) break
        } else {
            if (segment.optional && !optional) {
                optional = true
                if (suffix === '-') dash = end - 1
            }
            params++
            suffix = ''
            if (segment.regex !== DEFAULT_PARAM_REGEX) allDefault = false
        }
    }
    return {
        end,
        // after an optional param static text is optional too
        suffix: optional ? '' : suffix,
        atomic: params > 1 && allDefault,
        dash,
    }
}

function nonCapturing(segment: TParsedSegment): string {
    return segment.type === EPathSegmentType.STATIC
        ? escapeRegex(segment.value)
        : segment.regex.replace(/^\((?:\?:)?/, '(?:')
}

/**
 * Generates the regex source of a route; its capture groups are numbered from
 * `firstGroup`, for a source that is embedded in a bigger regex.
 *
 * An optional param is in one optional group with the separator before it,
 * `(?:\/([^\/]+)?)?`: without the separator it has no value. A group that a
 * slash opens holds the rest of its path segment (`/:a?-:b?`).
 *
 * The `-` before the first optional param (`/:from-:to?`) may be absent. The
 * params before it would take it as a part of their value, so each of them
 * first tries to leave it: `((?:R)(?=\-)|(?:R))`.
 *
 * Several default params in one path segment (`/:from-:to/details`) are matched
 * as an atomic group, `(?=(...))\N`: once the params are split, a mismatch
 * further on must not try all the other splits (polynomial in the length of the
 * path). No match is lost: default params do not cross a slash, and the greedy
 * first split always reaches the end of the path segment.
 */
export function generateFullMatchRegex(
    segments: TParsedSegment[],
    firstGroup = 1,
): TFullMatchRegex {
    let regex = ''
    let optional = false
    let nextGroup = firstGroup
    const paramGroups = new Map<string, number[]>()
    let scanned: TPathSegment | undefined
    let atomicGroup = 0 // the open atomic group, 0 when there is none
    let slashOpen = false // the optional group of a slash
    let dashOpen = false // the optional group of a `-`
    const closeAtomic = () => {
        if (atomicGroup) regex += `))\\${atomicGroup}`
        atomicGroup = 0
    }
    const closeDash = () => {
        if (dashOpen) regex += ')?'
        dashOpen = false
    }
    const closePathSegment = () => {
        closeDash()
        closeAtomic()
        if (slashOpen) regex += ')?'
        slashOpen = false
    }
    const openSlash = () => {
        closePathSegment()
        regex += '(?:\\/'
        slashOpen = true
    }
    const openDash = () => {
        closeDash()
        regex += '(?:\\-'
        dashOpen = true
    }
    segments.forEach((segment, i) => {
        switch (segment.type) {
            case EPathSegmentType.STATIC: {
                let { value } = segment
                if (optional) {
                    if (value === '/') {
                        openSlash()
                    } else if (value === '-') {
                        openDash()
                    } else {
                        throw new Error(
                            `Static route segment "${value}" is not allowed after optional parameters.`,
                        )
                    }
                    break
                }
                if (i === scanned?.dash) {
                    openDash()
                    break
                }
                if (atomicGroup && i === scanned!.end) {
                    const { suffix } = scanned!
                    regex += escapeRegex(suffix)
                    closeAtomic()
                    value = value.slice(suffix.length)
                }
                const next = segments[i + 1] as
                    | TParsedSegmentParametric
                    | undefined
                if (next?.optional && value.endsWith('/')) {
                    regex += escapeRegex(value.slice(0, -1))
                    openSlash()
                } else {
                    regex += escapeRegex(value)
                }
                break
            }
            case EPathSegmentType.VARIABLE:
            case EPathSegmentType.WILDCARD: {
                if (optional && !segment.optional)
                    throw new Error(
                        'Obligatory route parameters are not allowed after optional parameters. Use "?" to mark it as an optional route parameter.',
                    )
                if (!scanned || i >= scanned.end) {
                    scanned = scanPathSegment(segments, i)
                    if (scanned.atomic) {
                        if (scanned.suffix) {
                            // without the suffix no split can match: do not
                            // look for one
                            regex += `(?=[^\\/]*${escapeRegex(scanned.suffix)}(?:\\/|$))`
                        }
                        regex += '(?=('
                        atomicGroup = nextGroup++
                    }
                }
                if (i < scanned.dash) {
                    const value = nonCapturing(segment)
                    const rest = segments
                        .slice(i + 1, scanned.dash + 1)
                        .map(nonCapturing)
                        .join('')
                    regex += `(${value}(?=${rest})|${value})`
                } else {
                    regex += segment.regex
                }
                if (paramGroups.has(segment.value)) {
                    paramGroups.get(segment.value)!.push(nextGroup++)
                } else {
                    paramGroups.set(segment.value, [nextGroup++])
                }
                if (segment.optional) {
                    optional = true
                    regex += '?'
                }
                closeDash()
            }
        }
    })
    closePathSegment()
    return { regex, paramGroups, nextGroup }
}

export function generateFullMatchFunc<ParamsType = TProstoParamsType>(
    segments: TParsedSegment[],
    ignoreCase = false,
): TProstoRouteMatchFunc<ParamsType> {
    const str = new CodeString<
        (utils: typeof defaultMatchUtils) => TProstoRouteMatchFunc<ParamsType>
    >()
    const { regex, paramGroups } = generateFullMatchRegex(segments)
    for (const [name, groups] of paramGroups) {
        str.append(
            groups.length > 1
                ? `\tparams['${name}'] = [${groups.map((i) => `utils.safeDecodeURIComponent(a[${i}])`).join(', ')}]`
                : `\tparams['${name}'] = utils.safeDecodeURIComponent(a[${groups[0]}])`,
            true,
        )
    }
    str.prepend(
        [
            // `utils` defaults to the package's decoder
            'return function (path, params, utils = defaultUtils) {',
            `const a = path.match(/^${regex}$/${ignoreCase ? 'i' : ''})`,
            'if (a) {',
        ],
        true,
    )
    str.append(['}', 'return a', '}'], true)
    return str.generateFunction('defaultUtils')(defaultMatchUtils)
}

const defaultMatchUtils = { safeDecodeURIComponent }

export function generatePathBuilder<ParamsType = TProstoParamsType>(
    segments: TParsedSegment[],
): TProstoRouterPathBuilder<ParamsType> {
    const str = new CodeString<TProstoRouterPathBuilder<ParamsType>>()
    const obj: Record<string, number> = {}
    const index: Record<string, number> = {}
    segments.forEach((segment) => {
        switch (segment.type) {
            case EPathSegmentType.VARIABLE:
            case EPathSegmentType.WILDCARD:
                obj[segment.value] = obj[segment.value] || 0
                obj[segment.value]++
                index[segment.value] = 0
        }
    })
    str.append('let path = ""')
    segments.forEach((segment, i) => {
        if (segment.type === EPathSegmentType.STATIC) {
            const next = segments[i + 1]
            // the separator before an optional value goes out with the value
            const text =
                next && next.type !== EPathSegmentType.STATIC && next.optional
                    ? segment.value.replace(/[/-]$/, '')
                    : segment.value
            str.append(`\npath += ${JSON.stringify(text)}`)
            return
        }
        const name = JSON.stringify(segment.value)
        const value =
            obj[segment.value] > 1
                ? `params?.[${name}]?.[${index[segment.value]++}]`
                : `params?.[${name}]`
        if (segment.optional) {
            const before = segments[i - 1]
            const separator =
                before?.type === EPathSegmentType.STATIC
                    ? (/[/-]$/.exec(before.value)?.[0] ?? '')
                    : ''
            // optional values end a path: without one, what follows is left out
            str.append(`\nif (${value} == null) return path || "/"`)
            str.append(`\npath += ${JSON.stringify(separator)}`)
        }
        str.append(`\npath += ${value}`)
    })
    str.append('\nreturn path')

    return str.generateFunction('params')
}

/** Code that assigns the captures of a match `m` to `params`. */
function paramsFromMatch(paramGroups: TFullMatchRegex['paramGroups']): string {
    let code = ''
    for (const [name, groups] of paramGroups) {
        const values = groups.map((i) => `m[${i}]`)
        code +=
            values.length === 1
                ? `params['${name}'] = ${values[0]}\n`
                : `params['${name}'] = [${values.join(', ')}]\n`
    }
    return code
}

export function compileBucketMatcher(
    routes: TProstoRoute<unknown, unknown>[],
    ignoreCase: boolean,
): TProstoBucketMatchFunc {
    if (routes.length === 0) {
        return () => null
    }

    const regexParts: string[] = []
    const routeEntries: Array<{
        routeIndex: number
        delimiterGroupIndex: number
        paramGroups: TFullMatchRegex['paramGroups']
    }> = []

    let groupOffset = 1 // match[0] is full match, groups start at 1

    for (let ri = 0; ri < routes.length; ri++) {
        // the route's empty delimiter group comes first, its captures follow
        const delimiterGroupIndex = groupOffset
        const { regex, paramGroups, nextGroup } = generateFullMatchRegex(
            routes[ri].segments,
            delimiterGroupIndex + 1,
        )
        // Each route: ()(?:regex) where () is the empty delimiter group
        regexParts.push(`()(?:${regex})`)
        routeEntries.push({ routeIndex: ri, delimiterGroupIndex, paramGroups })
        groupOffset = nextGroup
    }

    let masterRegex: RegExp
    try {
        masterRegex = new RegExp(
            `^(?:${regexParts.join('|')})$`,
            // `s`: a line break is a character like any other
            ignoreCase ? 'is' : 's',
        )
    } catch {
        // Master regex too large (e.g. too many capture groups) — fall back
        // to matching each route's regex individually. Slower but always works.
        return compileIndividualMatchers(routes, ignoreCase)
    }

    // Build per-handler functions: delimiterIndex → (m, params) => route
    // Each handler extracts params from the match and returns the route
    const maxDelimiter =
        routeEntries[routeEntries.length - 1].delimiterGroupIndex
    const handlers: (
        | ((
              m: RegExpExecArray,
              params: TProstoParamsType,
          ) => TProstoRoute<unknown, unknown>)
        | undefined
    )[] = new Array(maxDelimiter + 1)

    for (const entry of routeEntries) {
        let hBody = paramsFromMatch(entry.paramGroups)
        hBody += `return route\n`
        const hFactory = new Function(
            'route',
            `return function(m, params) {\n${hBody}}`,
        ) as (
            route: TProstoRoute<unknown, unknown>,
        ) => (
            m: RegExpExecArray,
            params: TProstoParamsType,
        ) => TProstoRoute<unknown, unknown>
        handlers[entry.delimiterGroupIndex] = hFactory(routes[entry.routeIndex])
    }

    // Main matcher: single indexOf("", 1) to find which route matched. The
    // groups of the alternatives that did not match are undefined, so the
    // first '' is the matched route's delimiter, even when one of its own
    // captures (a regex that accepts '') is empty too.
    return function (path: string, params: TProstoParamsType) {
        const m = masterRegex.exec(path)
        if (!m) return null
        const idx = m.indexOf('', 1)
        const handler = handlers[idx]
        return handler ? handler(m, params) : null
    }
}

/**
 * Minimum number of routes a sub-bucket split must save (vs. one master regex
 * over the whole bucket) before it pays for the key extraction + Map lookup.
 */
const SUB_BUCKET_MIN_GAIN = 3

/**
 * Number of complete literal path segments a route starts with
 * (`/api/v1/:id` → 2, `/api/v1-:id` → 1, `/:id` → 0).
 */
function leadingLiteralSegments(route: TProstoRoute<unknown, unknown>): number {
    const first = route.segments[0]
    if (!first || first.type !== EPathSegmentType.STATIC) return 0
    const v = first.value
    if (v.charCodeAt(0) !== 47) return 0
    let count = 0
    for (let i = 1; i < v.length; i++) {
        if (v.charCodeAt(i) === 47) count++
    }
    return count
}

/**
 * Hash of the first `depth` segments of `path` (chars between the leading
 * slash and the `depth`-th following slash), or `undefined` when the path has
 * fewer segments. Computed in one charCode pass: no slicing, no string hashing.
 *
 * Soundness: a route can only match a path whose literal prefix is equal (or,
 * under ignoreCase, regex-case-insensitively equal) to the route's, so equal
 * prefixes must give equal hashes. Collisions merely merge candidate sets.
 * Under ignoreCase ASCII letters are folded and every non-ASCII char hashes
 * the same: the non-unicode `i` flag never maps non-ASCII to ASCII, so this
 * never separates two strings the regex treats as equal.
 */
function prefixHash(
    path: string,
    depth: number,
    ignoreCase: boolean,
): number | undefined {
    let h = 0
    let seen = 0
    for (let i = 1; i < path.length; i++) {
        let c = path.charCodeAt(i)
        if (c === 47 && ++seen === depth) return h
        if (ignoreCase) {
            if (c >= 97 && c <= 122) c -= 32
            else if (c > 127) c = 0
        }
        h = (Math.imul(h, 31) + c) & 0x3fffffff // stay in Smi range
    }
    return undefined
}

/**
 * Compiles a slash-count bucket of parametric routes.
 *
 * Instead of one alternation regex over every route of the bucket (exec cost
 * grows with the total number of capture groups), routes are split by their
 * first `D` literal path segments (hashed, see prefixHash) into sub-buckets
 * kept in a Map. A route with fewer than `D` leading literal segments
 * ("shallow") can match any key, so it is added to every sub-bucket and to
 * the fallback used for unknown keys.
 * Each sub-bucket keeps the bucket's priority order, and the only routes it
 * omits are those whose literal prefix differs from the path's — they cannot
 * match — so the first matching route is the same as with a single regex.
 *
 * When no split saves at least SUB_BUCKET_MIN_GAIN routes per lookup the
 * bucket is compiled as one regex (D = 0, previous behaviour).
 */
export function compileSubBucketedMatcher(
    routes: TProstoRoute<unknown, unknown>[],
    ignoreCase: boolean,
): TProstoBucketMatchFunc {
    const depths = routes.map(leadingLiteralSegments)
    let maxDepth = 0
    for (const d of depths) if (d > maxDepth) maxDepth = d

    // pick D minimising the largest sub-bucket (ties → smaller D: cheaper key)
    let bestDepth = 0
    let bestSize = routes.length
    for (let depth = 1; depth <= maxDepth; depth++) {
        const counts = new Map<number, number>()
        let shallow = 0
        for (let i = 0; i < routes.length; i++) {
            if (depths[i] < depth) {
                shallow++
                continue
            }
            const key = prefixHash(
                routes[i].segments[0].value,
                depth,
                ignoreCase,
            )!
            counts.set(key, (counts.get(key) || 0) + 1)
        }
        let largest = 0
        for (const c of counts.values()) if (c > largest) largest = c
        if (largest + shallow < bestSize) {
            bestSize = largest + shallow
            bestDepth = depth
        }
    }

    if (bestDepth === 0 || routes.length - bestSize < SUB_BUCKET_MIN_GAIN) {
        return compileBucketMatcher(routes, ignoreCase)
    }

    const depth = bestDepth
    const groups = new Map<number, TProstoRoute<unknown, unknown>[]>()
    const shallowRoutes: TProstoRoute<unknown, unknown>[] = []
    for (let i = 0; i < routes.length; i++) {
        if (depths[i] < depth) {
            // shallow: candidate for every key, appended in priority order
            shallowRoutes.push(routes[i])
            for (const group of groups.values()) group.push(routes[i])
            continue
        }
        const key = prefixHash(routes[i].segments[0].value, depth, ignoreCase)!
        let group = groups.get(key)
        if (!group) {
            // shallow routes seen so far precede this route in priority order
            group = shallowRoutes.slice()
            groups.set(key, group)
        }
        group.push(routes[i])
    }

    const matchers = new Map<number, TProstoBucketMatchFunc>()
    for (const [key, group] of groups) {
        matchers.set(key, compileBucketMatcher(group, ignoreCase))
    }
    const fallback =
        shallowRoutes.length > 0
            ? compileBucketMatcher(shallowRoutes, ignoreCase)
            : undefined

    return function (path: string, params: TProstoParamsType) {
        // an `undefined` key (path shallower than `depth`) is never in the Map
        const matcher =
            matchers.get(prefixHash(path, depth, ignoreCase)!) || fallback
        return matcher ? matcher(path, params) : null
    }
}

/**
 * Fallback: each route gets its own pre-compiled regex + param extractor.
 * Used when the master regex fails to compile (too many capture groups, etc).
 */
export function compileIndividualMatchers(
    routes: TProstoRoute<unknown, unknown>[],
    ignoreCase: boolean,
): TProstoBucketMatchFunc {
    const matchers: Array<{
        regex: RegExp
        route: TProstoRoute<unknown, unknown>
        extract: (m: RegExpExecArray, params: TProstoParamsType) => void
    }> = []

    for (const route of routes) {
        const { regex: source, paramGroups } = generateFullMatchRegex(
            route.segments,
        )
        const regex = new RegExp(`^${source}$`, ignoreCase ? 'is' : 's')
        const extractFn = new Function(
            'm',
            'params',
            paramsFromMatch(paramGroups),
        ) as (m: RegExpExecArray, params: TProstoParamsType) => void

        matchers.push({ regex, route, extract: extractFn })
    }

    return function (path: string, params: TProstoParamsType) {
        for (let i = 0; i < matchers.length; i++) {
            const m = matchers[i].regex.exec(path)
            if (m) {
                matchers[i].extract(m, params)
                return matchers[i].route
            }
        }
        return null
    }
}
