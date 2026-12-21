import { describe, it, expect } from 'vitest'
import { ProstoRouter } from '.'
import {
    compileBucketMatcher,
    compileIndividualMatchers,
    compileSubBucketedMatcher,
} from './match-utils'
import {
    THttpMethod,
    TProstoLookupResult,
    TProstoParamsType,
    TProstoRoute,
    TProstoRouterMethodIndex,
    TProstoRouterOptions,
} from './router.types'

type THandler = () => string

function mkRouter(routes: string[], options?: Partial<TProstoRouterOptions>) {
    const router = new ProstoRouter<THandler>({ silent: true, ...options })
    for (const r of routes) router.get(r, () => r)
    return router
}

function resolve(router: ProstoRouter<THandler>, path: string) {
    const found = router.lookup('GET', path) as
        | TProstoLookupResult<THandler>
        | undefined
    return found
        ? { route: found.route.handlers[0](), params: found.ctx.params }
        : undefined
}

function buckets(router: ProstoRouter<THandler>) {
    router.compile()
    const root = (
        router as unknown as {
            root: Record<string, TProstoRouterMethodIndex | undefined>
        }
    ).root
    return root.GET!.parametrics.byParts
}

const many = (n: number, f: (i: number) => string) =>
    Array.from({ length: n }, (_, i) => f(i))

describe('lookup params isolation (no leaks across lookups)', () => {
    it('static route returns a fresh params object per lookup', () => {
        const router = mkRouter(['/static/path'])
        const a = router.lookup('GET', '/static/path')!
        a.ctx.params.injected = 'x'
        const b = router.lookup('GET', '/static/path')!
        expect(b.ctx.params).toEqual({})
        expect(b.ctx.params).not.toBe(a.ctx.params)
        expect(b.ctx).not.toBe(a.ctx)
        expect(b.route).toBe(a.route)
    })

    it('static route params are mutable (not frozen)', () => {
        const router = mkRouter(['/static/path'])
        const a = router.lookup('GET', '/static/path')!
        expect(Object.isFrozen(a.ctx.params)).toBe(false)
        a.ctx.params.k = 'v'
        expect(a.ctx.params.k).toBe('v')
    })

    for (const cacheLimit of [0, 50]) {
        describe(`cacheLimit: ${cacheLimit}`, () => {
            it('parametric params do not leak between lookups', () => {
                const router = mkRouter(['/users/:id'], { cacheLimit })
                const a = router.lookup('GET', '/users/42')!
                expect(a.ctx.params).toEqual({ id: '42' })
                a.ctx.params.id = 'hacked'
                a.ctx.params.extra = 'x'
                const b = router.lookup('GET', '/users/42')!
                expect(b.ctx.params).toEqual({ id: '42' })
                b.ctx.params.id = 'again'
                expect(router.lookup('GET', '/users/42')!.ctx.params).toEqual({
                    id: '42',
                })
            })

            it('repeated-name (array) params do not leak', () => {
                const router = mkRouter(['/n/:name/:name'], { cacheLimit })
                const a = router.lookup('GET', '/n/a/b')!
                ;(a.ctx.params.name as string[]).push('c')
                const b = router.lookup('GET', '/n/a/b')!
                expect(b.ctx.params).toEqual({ name: ['a', 'b'] })
                expect(b.ctx.params.name).not.toBe(a.ctx.params.name)
            })

            it('static params do not leak', () => {
                const router = mkRouter(['/s'], { cacheLimit })
                router.lookup('GET', '/s')!.ctx.params.x = '1'
                expect(router.lookup('GET', '/s')!.ctx.params).toEqual({})
            })

            it('wildcard params do not leak', () => {
                const router = mkRouter(['/files/*'], { cacheLimit })
                router.lookup('GET', '/files/a/b')!.ctx.params['*'] = 'zz'
                expect(router.lookup('GET', '/files/a/b')!.ctx.params).toEqual({
                    '*': 'a/b',
                })
            })

            it('optional params keep undefined keys', () => {
                const router = mkRouter(['/opt/:a?/:b?'], { cacheLimit })
                router.lookup('GET', '/opt/1')
                const r = router.lookup('GET', '/opt/1')!
                expect(Object.keys(r.ctx.params).sort()).toEqual(['a', 'b'])
                expect(r.ctx.params).toEqual({ a: '1', b: undefined })
            })
        })
    }

    it('cached lookups still resolve the same route', () => {
        const router = mkRouter(['/users/:id', '/s'], { cacheLimit: 10 })
        const a = router.lookup('GET', '/users/1')!
        const b = router.lookup('GET', '/users/1')!
        expect(b.route).toBe(a.route)
        expect(router.lookup('GET', '/s')!.route).toBe(
            router.lookup('GET', '/s')!.route,
        )
    })
})

describe('parametric sub-buckets (by leading literal segments)', () => {
    it('resolves every route in a many-route bucket', () => {
        const routes = [
            ...many(200, (i) => `/api/v1/res${i}/:id`),
            ...many(200, (i) => `/api/v1/res${i}/:id/sub/:subId`),
        ]
        const router = mkRouter(routes)
        for (let i = 0; i < 200; i++) {
            expect(resolve(router, `/api/v1/res${i}/${i * 7}`)).toEqual({
                route: `/api/v1/res${i}/:id`,
                params: { id: String(i * 7) },
            })
            expect(resolve(router, `/api/v1/res${i}/a/sub/b`)).toEqual({
                route: `/api/v1/res${i}/:id/sub/:subId`,
                params: { id: 'a', subId: 'b' },
            })
        }
        expect(resolve(router, '/api/v1/res200/1')).toBeUndefined()
        expect(resolve(router, '/api/v2/res1/1')).toBeUndefined()
        expect(resolve(router, '/api/v1/res1/a/sib/b')).toBeUndefined()
    })

    it('keeps priority when a shallow route outranks keyed routes', () => {
        // '/api/:type/long-literal-suffix' has 1 leading literal segment but a
        // longer static part, so it sorts before '/api/resN/:id'
        const routes = [
            ...many(10, (i) => `/api/res${i}/:id`),
            '/api/:type/long-literal-suffix',
            '/api/:type/:id',
        ]
        const router = mkRouter(routes)
        expect(resolve(router, '/api/res3/long-literal-suffix')).toEqual({
            route: '/api/:type/long-literal-suffix',
            params: { type: 'res3' },
        })
        expect(resolve(router, '/api/res3/x')).toEqual({
            route: '/api/res3/:id',
            params: { id: 'x' },
        })
        // unknown leading literal → only shallow routes are candidates
        expect(resolve(router, '/api/other/x')).toEqual({
            route: '/api/:type/:id',
            params: { type: 'other', id: 'x' },
        })
        expect(resolve(router, '/api/other/long-literal-suffix')).toEqual({
            route: '/api/:type/long-literal-suffix',
            params: { type: 'other' },
        })
        expect(resolve(router, '/other/res3/x')).toBeUndefined()
    })

    it('keeps the sorted order inside a sub-bucket', () => {
        const routes = [
            ...many(10, (i) => `/order/k${i}/:id`),
            '/order/k1/a:key',
            '/order/k1/a1:key',
            '/order/k1/:x-:y',
        ]
        const router = mkRouter(routes)
        expect(resolve(router, '/order/k1/a123')).toEqual({
            route: '/order/k1/a1:key',
            params: { key: '23' },
        })
        expect(resolve(router, '/order/k1/a023')).toEqual({
            route: '/order/k1/a:key',
            params: { key: '023' },
        })
        expect(resolve(router, '/order/k1/b-c')).toEqual({
            route: '/order/k1/:x-:y',
            params: { x: 'b', y: 'c' },
        })
        expect(resolve(router, '/order/k1/bc')).toEqual({
            route: '/order/k1/:id',
            params: { id: 'bc' },
        })
    })

    it('param-first routes (no leading literal) stay reachable', () => {
        const routes = [...many(20, (i) => `/r${i}/:id`), '/:tenant/:id']
        const router = mkRouter(routes)
        expect(resolve(router, '/r19/5')!.route).toBe('/r19/:id')
        expect(resolve(router, '/zz/5')).toEqual({
            route: '/:tenant/:id',
            params: { tenant: 'zz', id: '5' },
        })
    })

    it('supports ignoreCase (ASCII and non-ASCII literals)', () => {
        const routes = [
            ...many(10, (i) => `/API/Res${i}/:id`),
            ...many(10, (i) => `/Ärger${i}/:id`),
            ...many(10, (i) => `/ΟΔΟΣ${i}/:id`),
        ]
        const router = mkRouter(routes, { ignoreCase: true })
        expect(resolve(router, '/api/RES3/AbC')).toEqual({
            route: '/API/Res3/:id',
            params: { id: 'AbC' },
        })
        expect(resolve(router, '/ärger4/X')!.route).toBe('/Ärger4/:id')
        expect(resolve(router, '/ÄRGER4/X')!.route).toBe('/Ärger4/:id')
        // σ / ς / Σ are case-insensitively equal for the regex
        expect(resolve(router, '/οδοσ5/1')!.route).toBe('/ΟΔΟΣ5/:id')
        expect(resolve(router, '/οδος5/1')!.route).toBe('/ΟΔΟΣ5/:id')
        const strict = mkRouter(routes)
        expect(resolve(strict, '/api/RES3/AbC')).toBeUndefined()
        expect(resolve(strict, '/API/Res3/AbC')!.route).toBe('/API/Res3/:id')
    })

    it('supports ignoreTrailingSlash', () => {
        const routes = many(10, (i) => `/api/res${i}/:id`)
        const router = mkRouter(routes, { ignoreTrailingSlash: true })
        expect(resolve(router, '/api/res3/1/')).toEqual({
            route: '/api/res3/:id',
            params: { id: '1' },
        })
        const strict = mkRouter(routes)
        expect(resolve(strict, '/api/res3/1/')).toBeUndefined()
        const mixed = mkRouter(routes, {
            ignoreTrailingSlash: true,
            ignoreCase: true,
        })
        expect(mixed.lookup('GET', '/API/res3/1/')!.ctx.params).toEqual({
            id: '1',
        })
    })

    it('keeps the %25 workaround and decodes params', () => {
        const routes = [
            ...many(10, (i) => `/p%20${i}/:id`),
            ...many(10, (i) => `/🍌${i}/:id`),
            ...many(10, (i) => `/test~${i}/:param`),
        ]
        const router = mkRouter(routes)
        expect(resolve(router, '/p%25203/x')).toEqual({
            route: '/p%203/:id',
            params: { id: 'x' },
        })
        expect(resolve(router, '/p 3/x')).toBeUndefined()
        expect(resolve(router, '/%F0%9F%8D%8C2/%23')).toEqual({
            route: '/🍌2/:id',
            params: { id: '#' },
        })
        expect(resolve(router, '/test%7E3/%2525')).toEqual({
            route: '/test~3/:param',
            params: { param: '%25' },
        })
        expect(resolve(router, '/test~3/a%20b')).toEqual({
            route: '/test~3/:param',
            params: { param: 'a b' },
        })
    })

    it('supports custom regex params (leading and trailing)', () => {
        const routes = [
            ...many(10, (i) => `/api/res${i}/:id([^\\/]+)-:n([^\\/]+)`),
            ...many(10, (i) => `/api/res${i}/:id([^\\/]+)`),
            '/:ver(v[^\\/]+)/res/:id',
        ]
        const router = mkRouter(routes)
        expect(resolve(router, '/api/res4/a-b')).toEqual({
            route: '/api/res4/:id([^\\/]+)-:n([^\\/]+)',
            params: { id: 'a', n: 'b' },
        })
        expect(resolve(router, '/api/res4/ab')).toEqual({
            route: '/api/res4/:id([^\\/]+)',
            params: { id: 'ab' },
        })
        expect(resolve(router, '/v2/res/7')).toEqual({
            route: '/:ver(v[^\\/]+)/res/:id',
            params: { ver: 'v2', id: '7' },
        })
        expect(resolve(router, '/x2/res/7')).toBeUndefined()
    })

    it('leaves wildcards and statics untouched', () => {
        const routes = [
            ...many(10, (i) => `/api/res${i}/:id`),
            '/api/res3/*',
            '/api/res3/static',
        ]
        const router = mkRouter(routes)
        expect(resolve(router, '/api/res3/static')!.route).toBe(
            '/api/res3/static',
        )
        expect(resolve(router, '/api/res3/x')!.route).toBe('/api/res3/:id')
        expect(resolve(router, '/api/res3/x/y')).toEqual({
            route: '/api/res3/*',
            params: { '*': 'x/y' },
        })
        expect(resolve(router, '/api/res11/x/y')).toBeUndefined()
    })

    it('works with cacheLimit', () => {
        const routes = many(20, (i) => `/api/res${i}/:id`)
        const router = mkRouter(routes, { cacheLimit: 5 })
        for (let round = 0; round < 3; round++) {
            for (let i = 0; i < 20; i++) {
                expect(resolve(router, `/api/res${i}/${round}`)).toEqual({
                    route: `/api/res${i}/:id`,
                    params: { id: String(round) },
                })
            }
        }
        expect(resolve(router, '/api/res20/1')).toBeUndefined()
    })

    it('handles routes added after the first lookup (recompile)', () => {
        const router = mkRouter(many(10, (i) => `/api/res${i}/:id`))
        expect(resolve(router, '/api/res3/1')!.route).toBe('/api/res3/:id')
        router.get('/api/:any/:id', () => '/api/:any/:id')
        expect(resolve(router, '/api/zzz/1')!.route).toBe('/api/:any/:id')
        expect(resolve(router, '/api/res3/1')!.route).toBe('/api/res3/:id')
    })

    it('matches the single-regex bucket matcher exactly (fuzz)', () => {
        const words = ['api', 'API', 'v1', 'res', 'Res', 'ärg', 'x', 'k1', 'k2']
        let seed = 7
        const rnd = (n: number) => {
            seed = (seed * 1103515245 + 12345) & 0x7fffffff
            return seed % n
        }
        const pick = <T>(a: T[]) => a[rnd(a.length)]
        const routes = new Set<string>()
        for (let i = 0; i < 300; i++) {
            const len = 2 + rnd(4)
            const parts: string[] = []
            for (let j = 0; j < len; j++) {
                const roll = rnd(10)
                if (roll < 6) parts.push(pick(words) + (rnd(3) ? '' : rnd(5)))
                else if (roll < 8) parts.push(':p' + j)
                else if (roll < 9) parts.push(pick(words) + '-:q' + j)
                else parts.push(':c' + j + '([^\\/]+)')
            }
            if (!parts.some((p) => p.includes(':'))) parts.push(':last')
            routes.add('/' + parts.join('/'))
        }
        const paths: string[] = []
        for (const r of routes) {
            for (let k = 0; k < 4; k++) {
                const segs = r
                    .slice(1)
                    .split('/')
                    .map((s) => {
                        if (s.includes(':') && !s.endsWith(':last')) {
                            const lit = s.split(':')[0]
                            return lit + pick(['1', 'ab', 'x-y', '', 'API'])
                        }
                        if (s === ':last') return 'z'
                        if (rnd(4) === 0) return pick(words)
                        return rnd(3) === 0 ? s.toUpperCase() : s
                    })
                paths.push('/' + segs.join('/'))
            }
        }

        for (const ignoreCase of [false, true]) {
            const router = mkRouter([...routes], { ignoreCase })
            let compared = 0
            let matched = 0
            for (const [, bucket] of buckets(router)) {
                const ref = compileBucketMatcher(bucket, ignoreCase)
                const sub = compileSubBucketedMatcher(bucket, ignoreCase)
                for (const path of paths) {
                    const p1: TProstoParamsType = {}
                    const p2: TProstoParamsType = {}
                    const r1 = ref(path, p1) as TProstoRoute<unknown> | null
                    const r2 = sub(path, p2) as TProstoRoute<unknown> | null
                    expect(r2?.path, path).toBe(r1?.path)
                    expect(p2, path).toEqual(p1)
                    compared++
                    if (r1) matched++
                }
            }
            expect(compared).toBeGreaterThan(1000)
            expect(matched).toBeGreaterThan(100)
        }
    })
})

describe('empty values: params and wildcards match one or more characters', () => {
    // A default `:param` or `*` matches one or more characters, so it does not
    // match an empty segment: the lookup moves on to the next route (404 when
    // none matches). Mark it `?` to allow its absence, or write the regex out
    // (`:x([^\/]*)`, `*(.*)`) to accept an empty value. Lookup, `test()` and
    // the individual fallback matcher agree for every regex.
    it('an empty segment does not match a default param', () => {
        const router = mkRouter(['/a/:x', '/a/:x/b/:y'])
        expect(resolve(router, '/a/')).toBeUndefined()
        expect(resolve(router, '/a//b/1')).toBeUndefined()
        expect(resolve(router, '/a/1/b/')).toBeUndefined()
        expect(resolve(router, '/a/1')!.params).toEqual({ x: '1' })
    })

    it('an empty segment matches no route of the bucket', () => {
        const router = mkRouter(['/a/:x', '/:y/:z'])
        expect(resolve(router, '/a/')).toBeUndefined()
        expect(resolve(router, '/b/')).toBeUndefined()
        expect(resolve(router, '/b/1')!.route).toBe('/:y/:z')
    })

    it('same with sub-buckets active', () => {
        const router = mkRouter(many(10, (i) => `/api/res${i}/:id`))
        expect(resolve(router, '/api/res3/')).toBeUndefined()
        expect(resolve(router, '/api/res3/1')!.params).toEqual({ id: '1' })
    })

    it('a default wildcard does not match an empty value either', () => {
        const router = mkRouter(['/a/:x', '/a/*'])
        expect(resolve(router, '/a/')).toBeUndefined()
        expect(resolve(router, '/a/1/2')).toEqual({
            route: '/a/*',
            params: { '*': '1/2' },
        })
    })

    it('a route that would capture an empty value does not hide later routes', () => {
        // `/x/:a-:b` is tried first (longer static part); for `/x/foo-` its
        // `b` would be empty, so `/x/:c` serves it
        const router = mkRouter(['/x/:c', '/x/:a-:b'])
        expect(resolve(router, '/x/foo-')).toEqual({
            route: '/x/:c',
            params: { c: 'foo-' },
        })
        expect(resolve(router, '/x/foo-bar')).toEqual({
            route: '/x/:a-:b',
            params: { a: 'foo', b: 'bar' },
        })
        // same in the wildcard matcher: `/f/*.js` is tried before `/f/*`
        const wild = mkRouter(['/f/*', '/f/*.js'])
        expect(resolve(wild, '/f/.js')).toEqual({
            route: '/f/*',
            params: { '*': '.js' },
        })
        expect(resolve(wild, '/f/a.js')!.route).toBe('/f/*.js')
    })

    describe('a regex that accepts an empty value matches it everywhere', () => {
        const cases: [string, string, TProstoParamsType][] = [
            ['/a/:v([^\\/]*)', '/a/', { v: '' }],
            ['/w/*(.*)', '/w/', { '*': '' }],
            ['/n/:id(\\d*)', '/n/', { id: '' }],
            ['/x/:a([^\\/]*)-:b', '/x/-b', { a: '', b: 'b' }],
        ]
        for (const [path, url, params] of cases) {
            it(`${path} for ${url}: lookup, test() and the fallback`, () => {
                const router = mkRouter([path])
                expect(resolve(router, url)).toEqual({ route: path, params })

                const handle = router.get(path, () => path)
                const tested: TProstoParamsType = {}
                expect(handle.test(url, tested)).toBeTruthy()
                expect(tested).toEqual(params)

                const route = router.getRoutes()[0] as TProstoRoute<
                    unknown,
                    unknown
                >
                const fallback: TProstoParamsType = {}
                expect(
                    compileIndividualMatchers([route], false)(url, fallback),
                ).toBe(route)
                expect(fallback).toEqual(params)
            })
        }

        it('when the matched route is not the first of its bucket', () => {
            // one master regex: `/a/:v([^\/]*)-x` (longer static) comes first
            const router = mkRouter(['/a/:v([^\\/]*)', '/a/:v([^\\/]*)-x'])
            expect(resolve(router, '/a/')).toEqual({
                route: '/a/:v([^\\/]*)',
                params: { v: '' },
            })
            expect(resolve(router, '/a/-x')).toEqual({
                route: '/a/:v([^\\/]*)-x',
                params: { v: '' },
            })
            expect(resolve(router, '/a/k-x')!.route).toBe('/a/:v([^\\/]*)-x')
            expect(resolve(router, '/a/k')!.route).toBe('/a/:v([^\\/]*)')
        })

        it('the default regex agrees with the fallback too', () => {
            const router = mkRouter(['/a/:v'])
            const route = router.getRoutes()[0] as TProstoRoute<
                unknown,
                unknown
            >
            expect(compileIndividualMatchers([route], false)('/a/', {})).toBe(
                null,
            )
            expect(router.get('/a/:v', () => '').test('/a/', {})).toBe(null)
        })
    })

    it('`:v?` and `*?` allow absence', () => {
        const router = mkRouter(['/a/:v?', '/w/*?'])
        for (const url of ['/a/', '/a']) {
            expect(resolve(router, url)).toEqual({
                route: '/a/:v?',
                params: { v: undefined },
            })
        }
        expect(resolve(router, '/a/x')!.params).toEqual({ v: 'x' })
        for (const url of ['/w/', '/w']) {
            expect(resolve(router, url)).toEqual({
                route: '/w/*?',
                params: { '*': undefined },
            })
        }
        expect(resolve(router, '/w/x/y')!.params).toEqual({ '*': 'x/y' })
    })

    for (const ignoreTrailingSlash of [false, true]) {
        it(`lookup and test() agree (ignoreTrailingSlash: ${ignoreTrailingSlash})`, () => {
            const rows: [
                string,
                string,
                Record<string, string | undefined> | undefined,
            ][] = [
                ['/a/', '/a/:v', undefined],
                ['/w/', '/w/*', undefined],
                ['/z/.js', '/z/*.js', undefined],
                ['/x/foo-', '/x/:a-:b', undefined],
                ['/a/', '/a/:v?', { v: undefined }],
                ['/a', '/a/:v?', { v: undefined }],
            ]
            for (const [url, path, params] of rows) {
                const router = mkRouter([path], { ignoreTrailingSlash })
                expect(resolve(router, url)?.params).toEqual(params)
                const tested: TProstoParamsType = {}
                const match = router.get(path, () => path).test(url, tested)
                expect(match ? tested : undefined).toEqual(params)
            }
        })
    }
})

describe('per-call ignoreTrailingSlash', () => {
    for (const cacheLimit of [0, 50]) {
        it(`is honoured without router-level options (cacheLimit: ${cacheLimit})`, () => {
            const router = mkRouter(
                [
                    '/static/path',
                    '/users/:id',
                    ...many(10, (i) => `/api/res${i}/:id`),
                ],
                { cacheLimit },
            )
            for (let round = 0; round < 2; round++) {
                expect(
                    router.lookup('GET', '/static/path/', true)?.route.path,
                ).toBe('/static/path')
                expect(
                    router.lookup('GET', '/users/42/?q=1', true)?.ctx.params,
                ).toEqual({ id: '42' })
                expect(
                    router.lookup('GET', '/api/res3/x/', true)?.ctx.params,
                ).toEqual({ id: 'x' })
                // without the flag (or with false) the trailing slash still misses
                expect(router.lookup('GET', '/static/path/')).toBeUndefined()
                expect(
                    router.lookup('GET', '/users/42/', false),
                ).toBeUndefined()
                expect(router.lookup('GET', '/api/res3/x/')).toBeUndefined()
            }
        })
    }

    it('combines with ignoreCase', () => {
        const router = mkRouter(['/Users/:id'], { ignoreCase: true })
        expect(router.lookup('GET', '/users/1/', true)?.ctx.params).toEqual({
            id: '1',
        })
        expect(router.lookup('GET', '/users/1/')).toBeUndefined()
    })

    it('keeps "/" as is', () => {
        const router = mkRouter(['/'])
        expect(router.lookup('GET', '/', true)?.route.path).toBe('')
    })
})

describe('several params in one path segment', () => {
    const lookup = (route: string, path: string, options?: Partial<TProstoRouterOptions>) =>
        resolve(mkRouter([route], options), path)?.params

    it('splits greedily, whatever follows the path segment', () => {
        for (const rest of ['', '/summary']) {
            const route = '/log/:y-:m-:d' + rest
            for (const [values, params] of [
                ['2026-12-21', { y: '2026', m: '12', d: '21' }],
                ['a-b-c-d', { y: 'a-b', m: 'c', d: 'd' }],
                ['a-----', { y: 'a-', m: '-', d: '-' }],
                ['-----', { y: '-', m: '-', d: '-' }],
                ['a-b', undefined],
                ['a-b-', undefined],
                ['', undefined],
            ] as const) {
                expect(lookup(route, `/log/${values}${rest}`), values).toEqual(
                    params,
                )
            }
        }
    })

    it('keeps static text around the params', () => {
        const route = '/v:major-to-:minor-beta/x'
        expect(lookup(route, '/v1-to-2-beta/x')).toEqual({
            major: '1',
            minor: '2',
        })
        expect(lookup(route, '/v1-to-2-beta-beta/x')).toEqual({
            major: '1',
            minor: '2-beta',
        })
        expect(lookup(route, '/v1-to-2/x')).toBeUndefined()
        expect(lookup(route, '/v1-to-2-betas/x')).toBeUndefined()
    })

    it('several such routes in one bucket each get their own captures', () => {
        const router = mkRouter([
            '/:kind/:from-:to/details',
            '/:kind/:y-:m-:d/summary',
            '/:kind/:id/:from-:to',
            '/:a-:b/:c-:d/:e-:f',
            '/:p-:p/:p-:p/pairs',
            '/:kind/:id/plain',
        ])
        expect(buckets(router).size).toBe(1)
        for (const [path, route, params] of [
            [
                '/x/ams-lax/details',
                '/:kind/:from-:to/details',
                { kind: 'x', from: 'ams', to: 'lax' },
            ],
            [
                '/x/2026-12-21/summary',
                '/:kind/:y-:m-:d/summary',
                { kind: 'x', y: '2026', m: '12', d: '21' },
            ],
            ['/x/7/plain', '/:kind/:id/plain', { kind: 'x', id: '7' }],
            [
                '/1-2/3-4/pairs',
                '/:p-:p/:p-:p/pairs',
                { p: ['1', '2', '3', '4'] },
            ],
            [
                '/1/2/3-4',
                '/:kind/:id/:from-:to',
                { kind: '1', id: '2', from: '3', to: '4' },
            ],
            ['/1/2/3', undefined, undefined],
        ] as const) {
            const found = resolve(router, path)
            expect(found?.route, path).toBe(route)
            expect(found?.params, path).toEqual(params)
        }
    })

    it('the fallback without a master regex extracts the same params', () => {
        const router = mkRouter([
            '/:k/:y-:m-:d/summary',
            '/:k/:from-:to/details',
        ])
        const routes = [...buckets(router).values()][0]
        const matcher = compileIndividualMatchers(routes, false)
        const params: TProstoParamsType = {}
        expect(matcher('/k/a-b-c/details', params)?.path).toBe(
            '/:k/:from-:to/details',
        )
        expect(params).toEqual({ k: 'k', from: 'a-b', to: 'c' })
    })

    it('ignoreCase: static text in any case, values keep theirs', () => {
        const route = '/Log/:from-To-:till/Details'
        const options = { ignoreCase: true }
        expect(lookup(route, '/lOG/Ab-tO-Cd/dETAILS', options)).toEqual({
            from: 'Ab',
            till: 'Cd',
        })
        expect(lookup(route, '/lOG/Ab-tO-Cd/dETAIL', options)).toBeUndefined()
    })

    it('encoded characters: decoded in the values, an encoded slash is not a separator', () => {
        const route = '/f/:from-:to/details'
        expect(lookup(route, '/f/a%20b-%C3%A9%25/details')).toEqual({
            from: 'a b',
            to: 'é%',
        })
        expect(lookup(route, '/f/a%2Fb-c/details')).toEqual({
            from: 'a/b',
            to: 'c',
        })
    })

    it('a custom regex in the path segment may give up a longer match', () => {
        const route = '/t/:name-:n(\\d+)-:rest/x'
        expect(lookup(route, '/t/a-1-2-b/x')).toEqual({
            name: 'a-1',
            n: '2',
            rest: 'b',
        })
        expect(lookup(route, '/t/a-b-c/x')).toBeUndefined()
        expect(lookup('/t/:n(\\d+)h:m(\\d+)m/x', '/t/10h30m/x')).toEqual({
            n: '10',
            m: '30',
        })
    })

    it('optional params, in the path segment and after it', () => {
        const inside = '/r/:from-:to?'
        expect(lookup(inside, '/r/1-2')).toEqual({ from: '1', to: '2' })
        expect(lookup(inside, '/r/1-')).toEqual({ from: '1', to: undefined })
        const after = '/r/:from-:to/:page?'
        expect(lookup(after, '/r/1-2')).toEqual({
            from: '1',
            to: '2',
            page: undefined,
        })
        expect(lookup(after, '/r/1-2/3')).toEqual({
            from: '1',
            to: '2',
            page: '3',
        })
    })

    it('the handle test() fills the params', () => {
        const router = new ProstoRouter({ silent: true })
        const { test } = router.get('/log/:y-:m-:d/summary', () => {})
        const params: TProstoParamsType = {}
        expect(test('/log/a-b-c/summary', params)).toBeTruthy()
        expect(params).toEqual({ y: 'a', m: 'b', d: 'c' })
        expect(test('/log/a-b-c/other', {})).toBeNull()
    })

    it.each([
        ['/log/:y-:m-:d/summary', '/x'],
        ['/log/:y-:m-:d-log/x', '/x'],
        ['/log/:y-:m-:d-log', ''],
        ['/log/:y-:m-:d/:page?', '/x/y'],
        ['/log/:y-:m-:d?', '/x'],
        ['/*/:y-:m-:d', '/x'],
    ])('a mismatch after %s does not try every split', (route, rest) => {
        const router = mkRouter([route])
        router.compile()
        const start = performance.now()
        expect(resolve(router, '/log/' + '-'.repeat(3000) + rest)).toBe(
            undefined,
        )
        // seconds when every split is tried, under a millisecond otherwise
        expect(performance.now() - start).toBeLessThan(500)
    })
})

describe('names of Object.prototype members are ordinary methods and paths', () => {
    it.each([0, 10])('cacheLimit %i', (cacheLimit) => {
        const router = mkRouter(['/x', '/u/:id'], { cacheLimit })
        for (const name of ['constructor', 'toString', '__proto__']) {
            const method = name as THttpMethod
            expect(router.lookup(method, '/x')).toBeUndefined()
            expect(router.lookup('GET', name)).toBeUndefined()
            const handler = () => name
            router.on(method, '/' + name, handler)
            expect(router.lookup(method, '/' + name)?.route.handlers).toEqual([
                handler,
            ])
        }
        expect(resolve(router, '/x')?.route).toBe('/x')
    })
})

describe('an optional param has a value only behind its separator', () => {
    // [route, path, params]; undefined: no match
    const cases: [string, string, Record<string, unknown> | undefined][] = [
        ['/list/:id?', '/list', { id: undefined }],
        ['/list/:id?', '/list/', { id: undefined }],
        ['/list/:id?', '/list/5', { id: '5' }],
        ['/list/:id?', '/listfoo', undefined],
        ['/list/:id?', '/list-5', undefined],
        ['/list/:id?', '/list/5/6', undefined],
        ['/w/*?', '/w', { '*': undefined }],
        ['/w/*?', '/w/', { '*': undefined }],
        ['/w/*?', '/w/a/b', { '*': 'a/b' }],
        ['/w/*?', '/wa/b', undefined],
        ['/:a?/:b?', '/', { a: undefined, b: undefined }],
        ['/:a?/:b?', '/1', { a: '1', b: undefined }],
        ['/:a?/:b?', '/1/2', { a: '1', b: '2' }],
        ['/v/:a?/:b?', '/v', { a: undefined, b: undefined }],
        ['/v/:a?/:b?', '/v/1/', { a: '1', b: undefined }],
        ['/v/:a?/:b?', '/v/1/2', { a: '1', b: '2' }],
        ['/v/:a?/:b?', '/v1/2', undefined],
        ['/v/:a?/:b?', '/v1', undefined],
        // the slash is there, the regex of `a` does not take the value
        ['/v/:a(\\d+)?/:b?', '/v/x', { a: undefined, b: 'x' }],
        ['/v/:a(\\d+)?/:b?', '/v/5x', { a: undefined, b: '5x' }],
        ['/u/:id/:tab?', '/u/7', { id: '7', tab: undefined }],
        ['/u/:id/:tab?', '/u/7/info', { id: '7', tab: 'info' }],
        ['/x/:a-:b?', '/x/1', { a: '1', b: undefined }],
        ['/x/:a-:b?', '/x/1-', { a: '1', b: undefined }],
        ['/x/:a-:b?', '/x/1-2', { a: '1', b: '2' }],
        ['/x/:a-:b?', '/x/1-2-3', { a: '1-2', b: '3' }],
        ['/x/:a-:b?', '/x/', undefined],
        ['/x/:a-:b?', '/x-1', undefined],
        ['/x/:a(\\d+)-:b?', '/x/12', { a: '12', b: undefined }],
        ['/x/:a(\\d+)-:b?', '/x/12-b', { a: '12', b: 'b' }],
        ['/x/:a(\\d+)-:b?', '/x/12b', undefined],
        ['/x/:y-:m-:d?', '/x/2026', undefined],
        [
            '/x/:y-:m-:d?',
            '/x/2026-12',
            { y: '2026', m: '12', d: undefined },
        ],
        ['/x/:y-:m-:d?', '/x/2026-12-21', { y: '2026', m: '12', d: '21' }],
        ['/x/:a-:b?/:c?', '/x/1/3', { a: '1', b: undefined, c: '3' }],
        ['/x/:a-:b?/:c?', '/x/1-2/3', { a: '1', b: '2', c: '3' }],
        // a slash opens its path segment: no `b` without it
        ['/x/:a?-:b?', '/x-5', undefined],
        ['/x/:a(\\d+)?-:b?', '/x/1-2', { a: '1', b: '2' }],
        ['/x/:a-:b-z/:c?', '/x/1-2-z/3', { a: '1', b: '2', c: '3' }],
        ['/x/:a-:b-z/:c?', '/x/1-2-z', { a: '1', b: '2', c: undefined }],
        ['/x/:a-:b-z/:c?', '/x/1-2-z3', undefined],
        // no separator in the route: the value follows directly
        ['/v:n(\\d+)?', '/v2', { n: '2' }],
    ]

    for (const ignoreCase of [false, true]) {
        it.each(cases)(
            `%s for %s (ignoreCase: ${ignoreCase})`,
            (route, path, params) => {
                const router = new ProstoRouter<THandler>({
                    silent: true,
                    ignoreCase,
                })
                const { test } = router.get(route, () => route)
                const asked = ignoreCase ? path.toUpperCase() : path
                const expected =
                    params &&
                    Object.fromEntries(
                        Object.entries(params).map(([k, v]) => [
                            k,
                            ignoreCase && typeof v === 'string'
                                ? v.toUpperCase()
                                : v,
                        ]),
                    )
                expect(resolve(router, asked)?.params).toEqual(expected)
                expect(resolve(router, asked + '?q=1/2-3')?.params).toEqual(
                    expected,
                )
                const tested: TProstoParamsType = {}
                expect(!!test(asked, tested)).toBe(!!params)
                expect(tested).toEqual(expected ?? {})
            },
        )
    }

    it('ignoreTrailingSlash', () => {
        const router = mkRouter(['/list/:id?', '/x/:a-:b?'], {
            ignoreTrailingSlash: true,
        })
        expect(resolve(router, '/list/')?.params).toEqual({ id: undefined })
        expect(resolve(router, '/list/5/')?.params).toEqual({ id: '5' })
        expect(resolve(router, '/listfoo/')).toBeUndefined()
        expect(resolve(router, '/x/1/')?.params).toEqual({
            a: '1',
            b: undefined,
        })
    })

    it.each([
        ['/api/users-admin', '/api/users/:id?'],
        ['/api/users/:id?', '/api/users-admin'],
        ['/api/:page', '/api/users/:id?'],
        ['/api/users/:id?', '/api/:page'],
        ['/api/users/:id?', '/*'],
        ['/*', '/api/users/:id?'],
    ])('a longer name goes to its own route: %s, then %s', (...routes) => {
        const router = mkRouter(routes)
        const other = routes.find((r) => r !== '/api/users/:id?')
        expect(resolve(router, '/api/users-admin')?.route).toBe(other)
        expect(resolve(router, '/api/users/5')).toEqual({
            route: '/api/users/:id?',
            params: { id: '5' },
        })
    })
})
