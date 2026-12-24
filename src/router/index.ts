export * from './router.types'
import { ProstoCache } from '@prostojs/cache'
import {
    DEFAULT_PARAM_REGEX,
    DEFAULT_WILDCARD_REGEX,
    parsePath,
} from '../parser'
import { EPathSegmentType, TParsedSegmentParametric } from '../parser/p-types'
import { safeDecodeURI, safeDecodeURIComponent } from '../utils/decode'
import { countOfSlashes } from '../utils/strings'
import {
    compileBucketMatcher,
    compileSubBucketedMatcher,
    generateFullMatchFunc,
    generatePathBuilder,
} from './match-utils'
import {
    THttpMethod,
    TProstoBucketMatchFunc,
    TProstoRouteHandler,
    TProstoRouterMainIndex,
    TProstoRoute,
    TProstoRoutsRegistry,
    TProstoParamsType,
    TProstoRouterPathBuilder,
    TProstoRouterMethodIndex,
    TProstoLookupResult,
    TProstoRouterOptions,
    TProstoRouteOptions,
} from './router.types'
import { ProstoTree } from '@prostojs/tree'
import { banner } from '../utils/banner'
import { TProstoRouteMatchFunc } from './router.types'

const methods: THttpMethod[] = [
    'GET',
    'PUT',
    'POST',
    'DELETE',
    'PATCH',
    'HEAD',
    'OPTIONS',
]

type TProstoRouterCache = Record<string, ProstoCache>

/**
 * An object without inherited keys: the method and the path of a lookup may
 * come from the client, so `constructor` or `toString` must not find anything.
 * An instance keeps V8's fast properties, `Object.create(null)` has slow ones
 * (a static lookup takes a third longer).
 */
const Dictionary = function () {} as unknown as new <T>() => T
Dictionary.prototype = Object.create(null)

// param regexes that get no ReDoS warning: the default, its empty-accepting
// form and the catch-all
const KNOWN_SAFE_PARAM_REGEXES = new Set([
    DEFAULT_PARAM_REGEX,
    '([^\\/]*)',
    '(.*)',
])

export class ProstoRouter<BaseHandlerType = TProstoRouteHandler> {
    protected readonly _options: TProstoRouterOptions

    protected cache?: TProstoRouterCache

    // pre-computed: true when sanitizePath can use the single-scan fast path
    protected readonly _fastSanitize: boolean

    protected _compiled = false

    // reusable instance fields – written by sanitizePath, read by _lookup
    private _normalPath = ''
    private _normalPathWithCase = ''
    private _hasEncoding = false

    constructor(_options?: Partial<TProstoRouterOptions>) {
        this._options = {
            ..._options,
        }
        this._fastSanitize =
            !this._options.ignoreTrailingSlash && !this._options.ignoreCase
        this._print(consoleInfo, 'The Router Initialized')
        if (_options?.cacheLimit) {
            this.cache = new Dictionary()
        }
    }

    /** Every console message of the router goes through here: `silent` mutes it. */
    private _print(write: (v: string) => void, v: string): void {
        if (!this._options.silent) write(v)
    }

    protected getMethodCache(method: THttpMethod): ProstoCache | undefined {
        if (!this.cache) return undefined
        if (!this.cache[method]) {
            this.cache[method] = new ProstoCache<TProstoLookupResult>({
                limit: this._options.cacheLimit || 0,
            })
        }
        return this.cache[method]
    }

    protected refreshCache(method: THttpMethod | '*') {
        if (this._options.cacheLimit && this.cache) {
            if (method === '*') {
                for (const key of Object.keys(this.cache)) {
                    this.cache[key].reset()
                }
            } else if (this.cache[method]) {
                this.cache[method].reset()
            }
        }
    }

    protected root: TProstoRouterMainIndex = new Dictionary()

    protected routes: TProstoRoute<unknown, unknown>[] = []

    protected routesRegistry: TProstoRoutsRegistry<unknown, unknown> = {}

    protected registerRoute<
        ParamsType = TProstoParamsType,
        HandlerType = BaseHandlerType,
    >(
        method: THttpMethod,
        path: string,
        options: TProstoRouteOptions,
        handler: HandlerType,
    ): TProstoRouterPathHandle<ParamsType> {
        this.refreshCache(method)
        this._compiled = false
        const opts = this.mergeOptions(options)
        const normalPath = ('/' + path)
            .replace(/^\/\//, '/')
            .replace(/\/$/, '')
            .replace(/%/g, '%25') // <-- workaround to avoid double decoding
        const { root } = this
        const segments = parsePath(normalPath)
        if (!root[method]) {
            root[method] = {
                statics: new Dictionary(),
                parametrics: {
                    byParts: new Map(),
                },
                wildcards: [],
            }
        }
        const rootMethod = root[method] as TProstoRouterMethodIndex

        const hasCustomRegex = segments.some(
            (s) =>
                s.type === EPathSegmentType.VARIABLE &&
                !KNOWN_SAFE_PARAM_REGEXES.has(s.regex),
        )
        if (hasCustomRegex) {
            this._print(
                consoleWarn,
                `Route "${path}" uses custom regex. ` +
                    'Ensure patterns do not allow catastrophic backtracking (ReDoS).',
            )
        }

        const isStatic =
            (segments.length === 1 &&
                segments[0].type === EPathSegmentType.STATIC) ||
            segments.length === 0
        // under ignoreCase, paths that lookup cannot tell apart are one route:
        // the registry key folds static text the way lookup compares it
        const { ignoreCase } = this._options
        let generalized = method + ':'
        let registryKey = generalized
        for (const s of segments) {
            if (s.type === EPathSegmentType.STATIC) {
                generalized += s.value
                registryKey += !ignoreCase
                    ? s.value
                    : isStatic
                      ? s.value.toLowerCase() // the lower-cased static table
                      : regexFoldCase(s.value) // the regex `i` flag
                continue
            }
            // a param's or wildcard's regex (as written) and its optional
            // marker are part of the key
            const optional = s.optional ? '?' : ''
            const part =
                s.type === EPathSegmentType.VARIABLE
                    ? '<VAR' + s.regex + optional + '>'
                    : s.value +
                      (s.regex === DEFAULT_WILDCARD_REGEX ? '' : s.regex) +
                      optional
            generalized += part
            registryKey += part
        }
        let route: TProstoRoute<HandlerType, ParamsType> = this.routesRegistry[
            registryKey
        ] as TProstoRoute<HandlerType, ParamsType>
        if (route) {
            if (this._options.disableDuplicatePath) {
                const error = `Attempt to register duplicated path: "${path}". Duplicate paths are disabled.\nYou can enable duplicated paths removing 'disableDuplicatePath' option.`
                this._print(consoleError, error)
                throw new Error(error)
            }
            if (route.handlers.includes(handler)) {
                this._print(
                    consoleError,
                    'Duplicate route with same handler ignored ' + generalized,
                )
            } else {
                this._print(
                    consoleWarn,
                    'Duplicate route registered ' + generalized,
                )
                route.handlers.push(handler)
            }
        } else {
            const isParametric = !!segments.find(
                (p) => p.type === EPathSegmentType.VARIABLE,
            )
            const firstOptional = segments.findIndex(
                (p) => (p as TParsedSegmentParametric).optional,
            )
            const isOptional = firstOptional >= 0
            const isWildcard = !!segments.find(
                (p) => p.type === EPathSegmentType.WILDCARD,
            )
            const hasSlashAllowingRegex =
                isParametric &&
                !isWildcard &&
                !isOptional &&
                segments.some(
                    (s) =>
                        s.type === EPathSegmentType.VARIABLE &&
                        !s.regex.includes('[^\\/]') &&
                        !s.regex.includes('[^/]') &&
                        !SLASH_FREE_REGEX.test(s.regex),
                )
            const lengths = segments
                .slice(0, firstOptional >= 0 ? firstOptional : undefined)
                .map((s) =>
                    s.type === EPathSegmentType.STATIC ? s.value.length : 0,
                )
            const normalPathCase = segments[0]
                ? this._options.ignoreCase
                    ? segments[0].value.toLowerCase()
                    : segments[0].value
                : '/'
            this.routesRegistry[registryKey] = route = {
                method,
                options: opts,
                path: normalPath,
                handlers: [handler],
                isStatic,
                isParametric,
                isOptional,
                isWildcard,
                segments,
                lengths,
                minLength: lengths.reduce((a, b) => a + b, 0),
                firstLength: lengths[0],
                firstStatic: normalPathCase.slice(0, lengths[0]),
                generalized,
                fullMatch: generateFullMatchFunc<unknown>(
                    segments,
                    this._options.ignoreCase,
                ),
                pathBuilder: generatePathBuilder<unknown>(segments),
            }
            this.routes.push(route as TProstoRoute<unknown, unknown>)
            if (route.isStatic) {
                rootMethod.statics[normalPathCase] = {
                    route: route as TProstoRoute<unknown, unknown>,
                }
            } else {
                // dynamic
                if (
                    route.isParametric &&
                    !route.isWildcard &&
                    !route.isOptional &&
                    !hasSlashAllowingRegex
                ) {
                    const countOfParts = route.segments
                        .filter((s) => s.type === EPathSegmentType.STATIC)
                        .map((s) => countOfSlashes(s.value))
                        .reduce((a, b) => a + b, 1)
                    const byParts = rootMethod.parametrics.byParts
                    let bucket = byParts.get(countOfParts)
                    if (!bucket) {
                        bucket = []
                        byParts.set(countOfParts, bucket)
                    }
                    insertSorted(
                        bucket,
                        route as TProstoRoute<unknown, unknown>,
                        routeSorter,
                    )
                    if (!rootMethod.parametrics.byPartsArray) {
                        rootMethod.parametrics.byPartsArray = []
                    }
                    rootMethod.parametrics.byPartsArray[countOfParts] = bucket
                } else if (
                    route.isWildcard ||
                    route.isOptional ||
                    hasSlashAllowingRegex
                ) {
                    if (route.isOptional && route.firstStatic.endsWith('/')) {
                        route.firstStatic = route.firstStatic.slice(0, -1)
                        route.firstLength--
                        route.minLength = Math.min(
                            route.minLength,
                            route.firstLength,
                        )
                    }
                    insertSorted(
                        rootMethod.wildcards,
                        route as TProstoRoute<unknown, unknown>,
                        routeSorter,
                    )
                }
            }
        }
        return {
            getPath: route.pathBuilder,
            getArgs: () =>
                route.segments
                    .filter(
                        (p) =>
                            p.type === EPathSegmentType.VARIABLE ||
                            p.type === EPathSegmentType.WILDCARD,
                    )
                    .map((s) => (s as TParsedSegmentParametric).name),
            getStaticPart: () => route.firstStatic,
            test: route.fullMatch,
            isStatic: route.isStatic,
            isParametric: route.isParametric,
            isWildcard: route.isWildcard,
            // the route's, so every registration of one route reports one key
            generalized: route.generalized,
        }
    }

    protected mergeOptions(options: TProstoRouteOptions): TProstoRouteOptions {
        return {
            ...options,
        }
    }

    public compile(): void {
        this._compileAll()
        this._compiled = true
    }

    protected _compileAll(): void {
        const ignoreCase = !!this._options.ignoreCase
        for (const method of Object.keys(this.root) as THttpMethod[]) {
            const rootMethod = this.root[method]
            if (!rootMethod) continue

            let maxSegCount = 0
            for (const segCount of rootMethod.parametrics.byParts.keys()) {
                if (segCount > maxSegCount) maxSegCount = segCount
            }
            const compiled: (TProstoBucketMatchFunc | undefined)[] = new Array(
                maxSegCount + 1,
            )
            for (const [segCount, bucket] of rootMethod.parametrics.byParts) {
                if (bucket.length > 0) {
                    compiled[segCount] = compileSubBucketedMatcher(
                        bucket,
                        ignoreCase,
                    )
                }
            }
            rootMethod.compiledBuckets = compiled

            if (rootMethod.wildcards.length > 0) {
                rootMethod.compiledWildcards = compileBucketMatcher(
                    rootMethod.wildcards as TProstoRoute<unknown, unknown>[],
                    ignoreCase,
                )
            }
        }
    }

    protected sanitizePath(path: string, ignoreTrailingSlash?: boolean): void {
        const end = path.indexOf('?')
        let slicedPath = end >= 0 ? path.slice(0, end) : path
        // the per-call flag must be honoured even on the fast path
        if (!this._fastSanitize || ignoreTrailingSlash) {
            const shouldIgnoreTrailingSlash =
                ignoreTrailingSlash || this._options.ignoreTrailingSlash
            if (
                shouldIgnoreTrailingSlash &&
                slicedPath.length > 1 &&
                slicedPath.charCodeAt(slicedPath.length - 1) === 47 // '/'
            ) {
                slicedPath = slicedPath.slice(0, slicedPath.length - 1)
            }
        }
        // skip safeDecodeURI call entirely when no % — avoids redundant indexOf inside it
        const hasEncoding = slicedPath.indexOf('%') >= 0
        const normalPath = hasEncoding
            ? safeDecodeURI(
                  slicedPath.replace(/%25/g, '%2525'), // <-- workaround to avoid double decoding
              )
            : slicedPath
        this._normalPath = normalPath
        this._hasEncoding = hasEncoding
        this._normalPathWithCase = this._options.ignoreCase
            ? normalPath.toLowerCase()
            : normalPath
    }

    public lookup<HandlerType = BaseHandlerType>(
        method: THttpMethod,
        path: string,
        ignoreTrailingSlash?: boolean,
    ): TProstoLookupResult<HandlerType> | void {
        if (!this.cache) {
            return this._lookup<HandlerType>(method, path, ignoreTrailingSlash)
        }
        const methodCache = this.getMethodCache(method)!
        const cacheKey =
            ignoreTrailingSlash !== undefined
                ? path + '\0' + (ignoreTrailingSlash ? '1' : '0')
                : path
        const cached = methodCache.get(
            cacheKey,
        ) as TProstoLookupResult<HandlerType>
        // cached results are never handed out directly: every lookup gets its
        // own params so a caller mutating them cannot leak into other requests
        if (cached) return cloneResult(cached)

        const result = this._lookup<HandlerType>(
            method,
            path,
            ignoreTrailingSlash,
        )
        if (result) {
            methodCache.set(cacheKey, cloneResult(result))
        }
        return result
    }

    private _lookup<HandlerType = BaseHandlerType>(
        method: THttpMethod,
        path: string,
        ignoreTrailingSlash?: boolean,
    ): TProstoLookupResult<HandlerType> | void {
        if (!this._compiled) {
            this._compileAll()
            this._compiled = true
        }

        this.sanitizePath(path, ignoreTrailingSlash)
        const normalPath = this._normalPath
        const normalPathWithCase = this._normalPathWithCase
        const rootMethod = this.root[method]
        if (!rootMethod) return

        // static lookup — fresh params per lookup: mutations must not leak
        // across requests
        const staticEntry = rootMethod.statics[normalPathWithCase]
        if (staticEntry) {
            return {
                route: staticEntry.route as TProstoRoute<HandlerType>,
                ctx: { params: {} },
            }
        }

        // count slashes only after static miss
        let slashCount = 0
        for (let i = 0; i < normalPath.length; i++) {
            if (normalPath.charCodeAt(i) === 47) slashCount++
        }

        const needsDecode = this._hasEncoding

        // parametric — compiled bucket regex
        const bucketMatcher = rootMethod.compiledBuckets?.[slashCount + 1]
        if (bucketMatcher) {
            const params: TProstoParamsType = {} as TProstoParamsType
            const matchedRoute = bucketMatcher(normalPath, params)
            if (matchedRoute) {
                if (needsDecode) decodeParams(params)
                return {
                    route: matchedRoute as TProstoRoute<HandlerType>,
                    ctx: { params },
                }
            }
        }

        // wildcards — compiled regex
        if (rootMethod.compiledWildcards) {
            const params: TProstoParamsType = {} as TProstoParamsType
            const matchedRoute = rootMethod.compiledWildcards(
                normalPath,
                params,
            )
            if (matchedRoute) {
                if (needsDecode) decodeParams(params)
                return {
                    route: matchedRoute as TProstoRoute<HandlerType>,
                    ctx: { params },
                }
            }
        }
    }

    public find(method: THttpMethod, path: string) {
        return this.lookup(method, path)
    }

    public on<ParamsType = TProstoParamsType, HandlerType = BaseHandlerType>(
        method: THttpMethod | '*',
        path: string,
        options: TProstoRouteOptions | HandlerType,
        handler?: HandlerType,
    ): TProstoRouterPathHandle<ParamsType> {
        const { opts, func } = extractOptionsAndHandler<HandlerType>(
            options,
            handler,
        )
        if (method === '*') {
            let first: TProstoRouterPathHandle<ParamsType> | undefined
            for (let i = 0; i < methods.length; i++) {
                const handle = this.registerRoute<ParamsType, HandlerType>(
                    methods[i],
                    path,
                    opts,
                    func,
                )
                if (!first) first = handle
            }
            return first!
        }
        return this.registerRoute<ParamsType, HandlerType>(
            method,
            path,
            opts,
            func,
        )
    }

    public all<ParamsType = TProstoParamsType, HandlerType = BaseHandlerType>(
        path: string,
        options: TProstoRouteOptions | HandlerType,
        handler?: HandlerType,
    ) {
        const { opts, func } = extractOptionsAndHandler<HandlerType>(
            options,
            handler,
        )
        return this.on<ParamsType, HandlerType>('*', path, opts, func)
    }

    public get<ParamsType = TProstoParamsType, HandlerType = BaseHandlerType>(
        path: string,
        options: TProstoRouteOptions | HandlerType,
        handler?: HandlerType,
    ) {
        const { opts, func } = extractOptionsAndHandler<HandlerType>(
            options,
            handler,
        )
        return this.on<ParamsType, HandlerType>('GET', path, opts, func)
    }

    public put<ParamsType = TProstoParamsType, HandlerType = BaseHandlerType>(
        path: string,
        options: TProstoRouteOptions | HandlerType,
        handler?: HandlerType,
    ) {
        const { opts, func } = extractOptionsAndHandler<HandlerType>(
            options,
            handler,
        )
        return this.on<ParamsType, HandlerType>('PUT', path, opts, func)
    }

    public post<ParamsType = TProstoParamsType, HandlerType = BaseHandlerType>(
        path: string,
        options: TProstoRouteOptions | HandlerType,
        handler?: HandlerType,
    ) {
        const { opts, func } = extractOptionsAndHandler<HandlerType>(
            options,
            handler,
        )
        return this.on<ParamsType, HandlerType>('POST', path, opts, func)
    }

    public patch<ParamsType = TProstoParamsType, HandlerType = BaseHandlerType>(
        path: string,
        options: TProstoRouteOptions | HandlerType,
        handler?: HandlerType,
    ) {
        const { opts, func } = extractOptionsAndHandler<HandlerType>(
            options,
            handler,
        )
        return this.on<ParamsType, HandlerType>('PATCH', path, opts, func)
    }

    public delete<
        ParamsType = TProstoParamsType,
        HandlerType = BaseHandlerType,
    >(
        path: string,
        options: TProstoRouteOptions | HandlerType,
        handler?: HandlerType,
    ) {
        const { opts, func } = extractOptionsAndHandler<HandlerType>(
            options,
            handler,
        )
        return this.on<ParamsType, HandlerType>('DELETE', path, opts, func)
    }

    public options<
        ParamsType = TProstoParamsType,
        HandlerType = BaseHandlerType,
    >(
        path: string,
        options: TProstoRouteOptions | HandlerType,
        handler?: HandlerType,
    ) {
        const { opts, func } = extractOptionsAndHandler<HandlerType>(
            options,
            handler,
        )
        return this.on<ParamsType, HandlerType>('OPTIONS', path, opts, func)
    }

    public head<ParamsType = TProstoParamsType, HandlerType = BaseHandlerType>(
        path: string,
        options: TProstoRouteOptions | HandlerType,
        handler?: HandlerType,
    ) {
        const { opts, func } = extractOptionsAndHandler<HandlerType>(
            options,
            handler,
        )
        return this.on<ParamsType, HandlerType>('HEAD', path, opts, func)
    }

    public getRoutes() {
        return this.routes
    }

    public toTree() {
        const rootStyle = (v: string) => __DYE_BOLD__ + v + __DYE_BOLD_OFF__
        const paramStyle = (v: string) =>
            __DYE_CYAN__ +
            __DYE_BOLD__ +
            ':' +
            v +
            __DYE_COLOR_OFF__ +
            __DYE_BOLD_OFF__
        const regexStyle = (v: string) =>
            __DYE_CYAN__ + __DYE_DIM__ + v + __DYE_DIM_OFF__ + __DYE_COLOR_OFF__
        const handlerStyle = (v: string) =>
            __DYE_BOLD__ +
            __DYE_GREEN_BRIGHT__ +
            '→ ' +
            __DYE_COLOR_OFF__ +
            __DYE_BOLD_OFF__ +
            v
        const methodStyle = (v: string) =>
            __DYE_DIM_OFF__ +
            __DYE_GREEN_BRIGHT__ +
            '• (' +
            v +
            ') ' +
            __DYE_COLOR_OFF__
        type TreeData = {
            label: string
            stylist?: (v: string) => string
            methods: THttpMethod[]
            children: TreeData[]
        }
        const data: TreeData = {
            label: '⁕ Router',
            stylist: rootStyle,
            methods: [],
            children: [],
        }

        function toChild(
            d: TreeData,
            label: string,
            stylist?: (v: string) => string,
        ) {
            let found = d.children.find((c) => c.label === label)
            if (!found) {
                found = {
                    label,
                    stylist,
                    methods: [],
                    children: [],
                }
                d.children.push(found)
            }
            return found
        }

        this.routes
            .sort((a, b) => (a.path > b.path ? 1 : -1))
            .forEach((route) => {
                let cur: TreeData = data
                let last = ''
                route.segments.forEach((s) => {
                    let parts
                    switch (s.type) {
                        case EPathSegmentType.STATIC:
                            parts = s.value.split('/')
                            last += parts.shift()
                            for (let i = 0; i < parts.length; i++) {
                                if (last) {
                                    cur = toChild(cur, last)
                                }
                                last = '/' + parts[i]
                            }
                            break
                        case EPathSegmentType.VARIABLE:
                        case EPathSegmentType.WILDCARD:
                            last += `${paramStyle(s.value)}${regexStyle(s.regex)}`
                    }
                })
                if (last) {
                    cur = toChild(cur, last, handlerStyle)
                    cur.methods.push(route.method)
                }
            })
        new ProstoTree<TreeData>({
            // blank node glyph: method lines align one column past it
            chars: { node: ' ' },
            renderLabel: (node: TreeData) => {
                const styledLabel = node.stylist
                    ? node.stylist(node.label)
                    : node.label
                return [styledLabel, ...node.methods.map(methodStyle)]
            },
        }).print(data)
    }
}

function cloneResult<HandlerType>(
    result: TProstoLookupResult<HandlerType>,
): TProstoLookupResult<HandlerType> {
    const src = result.ctx.params
    const params: TProstoParamsType = {}
    for (const key in src) {
        const val = src[key]
        params[key] = Array.isArray(val) ? val.slice() : val
    }
    return { route: result.route, ctx: { params } }
}

function decodeParams(params: TProstoParamsType): void {
    for (const key in params) {
        const val = params[key]
        if (typeof val === 'string') {
            params[key] = safeDecodeURIComponent(val) as string
        } else if (Array.isArray(val)) {
            for (let i = 0; i < val.length; i++) {
                val[i] = safeDecodeURIComponent(val[i]) as string
            }
        }
    }
}

function extractOptionsAndHandler<HandlerType = TProstoRouteHandler>(
    options: TProstoRouteOptions | HandlerType,
    handler?: HandlerType | undefined,
) {
    let opts: TProstoRouteOptions = {}
    let func: HandlerType = handler as HandlerType
    if (typeof options === 'function') {
        func = options as HandlerType
    } else {
        opts = options as TProstoRouteOptions
    }
    return { opts, func }
}

function insertSorted(
    arr: TProstoRoute<unknown>[],
    route: TProstoRoute<unknown>,
    cmp: (a: TProstoRoute<unknown>, b: TProstoRoute<unknown>) => number,
) {
    let lo = 0
    let hi = arr.length
    while (lo < hi) {
        const mid = (lo + hi) >>> 1
        if (cmp(arr[mid], route) <= 0) {
            lo = mid + 1
        } else {
            hi = mid
        }
    }
    arr.splice(lo, 0, route)
}

/**
 * Param regexes that surely match no slash: `\d`, `\w`, letters, digits and plain classes such as
 * `[a-z0-9_-]`. Such a route is ordered among the other params; anything else is tried after them.
 */
const SLASH_FREE_REGEX =
    /^(?:\\[dw.-]|[\w|+*?(){},:-]|\[-?(?:\\[dw.-]|\d-\d|[a-z]-[a-z]|[A-Z]-[A-Z]|[\w.~@+%])+-?\])+$/

function routeSorter(
    a: TProstoRoute<unknown>,
    b: TProstoRoute<unknown>,
): number {
    if (a.isWildcard !== b.isWildcard) {
        return a.isWildcard ? 1 : -1
    }
    const len = b.minLength - a.minLength
    if (len) return len
    for (let i = 0; i < a.lengths.length; i++) {
        // sort routes by length of each static segment
        const len = b.lengths[i] - a.lengths[i]
        if (len) return len
    }
    return 0
}

/**
 * Case folding of a non-unicode regex with the `i` flag (ECMAScript
 * Canonicalize): two strings fold equal exactly when such a regex treats them
 * as equal. Per code unit: upper-cased, unless that gives several units or
 * maps a non-ASCII unit to ASCII.
 */
function regexFoldCase(v: string): string {
    let folded = ''
    for (let i = 0; i < v.length; i++) {
        const ch = v[i]
        const up = ch.toUpperCase()
        folded +=
            up.length === 1 &&
            (ch.charCodeAt(0) < 128 || up.charCodeAt(0) >= 128)
                ? up
                : ch
    }
    return folded
}

function consoleError(v: string) {
    console.info(__DYE_RED_BRIGHT__ + banner() + v + __DYE_COLOR_OFF__)
}

function consoleWarn(v: string) {
    console.info(__DYE_YELLOW__ + banner() + v + __DYE_COLOR_OFF__)
}

function consoleInfo(v: string) {
    console.info(
        __DYE_GREEN__ +
            __DYE_DIM__ +
            banner() +
            v +
            __DYE_COLOR_OFF__ +
            __DYE_DIM_OFF__,
    )
}

export interface TProstoRouterPathHandle<ParamsType = TProstoParamsType> {
    /**
     * Path builder for the route
     * @param args - arguments of the path
     * @return string
     */
    getPath: TProstoRouterPathBuilder<ParamsType>

    /**
     * Provides static part of the path (before first var)
     * @returns string
     */
    getStaticPart: () => string

    /**
     * Provides a list of variables names in the path
     * @returns string[]
     */
    getArgs: () => string[]

    /**
     * Regex test the path to match
     * @param path - string path
     * @returns boolean
     */
    test: TProstoRouteMatchFunc<ParamsType>

    /**
     * true if the path is fully static
     */
    isStatic: boolean

    /**
     * true if the path has variables
     */
    isParametric: boolean

    /**
     * true if the path has widlcard(s)
     */
    isWildcard: boolean

    /**
     * a string with generalized path
     */
    generalized: string
}
