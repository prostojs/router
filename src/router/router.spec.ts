/* eslint-disable @typescript-eslint/no-unsafe-call */
/* eslint-disable @typescript-eslint/ban-ts-comment */
/* eslint-disable @typescript-eslint/no-empty-function */
import { describe, it, expect, vi, afterEach } from 'vitest'
import {
    ProstoRouter,
    THttpMethod,
    TProstoLookupResult,
    TProstoRouterOptions,
} from '.'
import { TProstoLookupContext } from '..'

const router = new ProstoRouter<TTestHandler>()
const basicRoutes = ['/apiRoot', '/apiRoot/nested']
const parametricRoutes = [
    // ignore case
    {
        r: '/api/user/:userName',
        check: '/api/user/JOHN',
        params: { userName: 'JOHN' },
    },
    {
        r: '/api/User/:userName/:type',
        check: '/api/User/JOHN/COMMON',
        params: { userName: 'JOHN', type: 'COMMON' },
    },
    {
        r: '/api/user/:userName-:type',
        check: '/api/user/ADAM-COMMON2?query=1234',
        params: { userName: 'ADAM', type: 'COMMON2' },
    },
    // others
    {
        r: '/api/time/:h(\\d{2})\\::m(\\d{2})',
        check: '/api/time/12:44',
        params: { h: '12', m: '44' },
    },
    { r: '/api/colon\\:path', check: '/api/colon:path', params: {} },
    {
        r: '/static/*',
        check: '/static/any-folder/any-file.md',
        params: { '*': 'any-folder/any-file.md' },
    },
    {
        r: '/static/*.js',
        check: '/static/only-js-folder/some-file.js',
        params: { '*': 'only-js-folder/some-file' },
    },
    {
        r: '/Static2/*/subfolder/*.exe',
        check: '/Static2/f1/subfolder/file.exe',
        params: { '*': ['f1', 'file'] },
    },
    {
        r: '/names/:name/:name/:name',
        check: '/names/John/Samatha/Doe',
        params: { name: ['John', 'Samatha', 'Doe'] },
    },
    {
        r: '/widlcard/*(\\d+)',
        check: '/widlcard/123456',
        params: { '*': '123456' },
    },

    {
        r: '/nested\\:run/:name',
        check: '/nested:run/name1',
        params: { name: 'name1' },
    },

    // optional
    {
        r: '/start/:v1?/:v2?/:v3?',
        check: '/start/1/2/3',
        params: { v1: '1', v2: '2', v3: '3' },
    },
]
const trickyRoutes = [
    '/api/users/award_winners',
    '/api/users/admins',
    '/api/users/:id',
    '/api/:resourceType/foo',

    '/static/param1',
    '/static/param2',
    '/static/:paramA/next',

    '/test/S/:file(\\S+).png',
    '/test/D/:file(\\D+).png',
]
const encodingCheck = [
    {
        r: '/[...]/a .md',
        checks: ['/[...]/a .md', '/[...]/a%20.md', '/%5B...%5D/a%20.md'],
    },
    {
        r: '/[...]/a%20.md',
        checks: ['/[...]/a%2520.md', '/%5B...%5D/a%2520.md'],
    },
    {
        r: '/asset%2f123/test',
        checks: ['/asset%252f123/test'],
    },
    {
        r: '/house%2325',
        checks: ['/house%252325'],
    },
]
const orderRoutes = [
    '/order/a:key/a01:key2',
    '/order/a1:key/a0:key2',

    '/order/b1:key/a0:key2',
    '/order/b1:key/a01:key2',

    '/order/c1:key/a0:key2/d1:k',
    '/order/c1:key/a01:key2/d:k',
]
const orderChecks = [
    { check: '/order/a123/a0123', to: orderRoutes[1] },
    { check: '/order/b123/a0123', to: orderRoutes[3] },
    { check: '/order/c123/a0123/d12', to: orderRoutes[5] },
]

const trickyRoutesDoubleEncoding = [
    { r: '/🍌/:id', check: '/%F0%9F%8D%8C/%23', params: { id: '#' } },
    { r: '/2/🍌/:id', check: '/2/%F0%9F%8D%8C/%2523', params: { id: '%23' } },
    { r: '/:id/🍌', check: '/%23/%F0%9F%8D%8C', params: { id: '#' } },
    { r: '/2/:id/🍌', check: '/2/%2523/%F0%9F%8D%8C', params: { id: '%23' } },

    { r: '/test~123/:param', check: '/test~123/%25', params: { param: '%' } },
    {
        r: '/2/test~123/:param',
        check: '/2/test%7E123/%2525',
        params: { param: '%25' },
    },
    {
        r: '/3/test~123/:param',
        check: '/3/test~123/%2525',
        params: { param: '%25' },
    },

    { r: '/4/%2F/:param', check: '/4/%252F/%2F', params: { param: '/' } },

    { r: '/5/:param', check: '/%35/%37', params: { param: '7' } },
    { r: '/52/:param', check: '/%352/%2537', params: { param: '%37' } },
]

type TTestHandler = (ctx: TProstoLookupContext) => void

function callHandler(found: TProstoLookupResult<TTestHandler>) {
    return found.route.handlers[0](found.ctx)
}

type THandler = () => string

function names(found: TProstoLookupResult<THandler> | void) {
    return found ? found.route.handlers.map((h) => h()) : undefined
}
function testPath(
    router: ProstoRouter<TTestHandler>,
    method: THttpMethod,
    path: string,
    correct: string,
    params?: Record<string, string | string[] | undefined>,
) {
    const found = router.find(method, path) as TProstoLookupResult<TTestHandler>
    expect(found).toBeDefined()
    expect(callHandler(found)).toEqual(correct)
    if (params) {
        expect(Object.keys(found.ctx.params).length).toEqual(
            Object.keys(params).length,
        )
        Object.keys(params).forEach((key) => {
            // expect(found.ctx.params).toHaveProperty(key)
            expect(found.ctx.params[key]).toEqual(params[key])
        })
    }
}

describe('ProstoRouter', () => {
    basicRoutes.forEach((r) => router.get(r, () => r))
    parametricRoutes.forEach((r) => router.get(r.r, () => r.r))
    trickyRoutes.forEach((r) => router.get(r, () => r))
    encodingCheck.forEach((r) => router.get(r.r, () => r.r))
    orderRoutes.forEach((r) => router.get(r, () => r))

    basicRoutes.forEach((r) => {
        it('must resolve basic ' + r, () => {
            testPath(router, 'GET', r, r)
        })
    })

    parametricRoutes.forEach((r) => {
        it(
            'must resolve parametric ' +
                r.check +
                ' -> ' +
                r.r +
                ' ' +
                JSON.stringify(r.params),
            () => {
                testPath(
                    router,
                    'GET',
                    r.check,
                    r.r,
                    r.params as unknown as Record<string, string | string[]>,
                )
            },
        )
    })

    trickyRoutes.forEach((r) => {
        it('must resolve tricky ' + r, () => {
            testPath(router, 'GET', r, r)
        })
    })

    encodingCheck.forEach((r) => {
        r.checks.forEach((c) => {
            it('must resolve encoded ' + c + ' -> ' + r.r, () => {
                testPath(router, 'GET', c, r.r)
            })
        })
    })

    orderChecks.forEach((r) => {
        it('must be in correct order ' + r.check + ' -> ' + r.to, () => {
            testPath(router, 'GET', r.check, r.to)
        })
    })

    it('must return proper path builder', () => {
        expect(router.get('/static/path1', () => {}).getPath({})).toEqual(
            '/static/path1',
        )
        expect(
            router
                .get('/parametric/path/:var', () => {})
                .getPath({ var: 'test' }),
        ).toEqual('/parametric/path/test')
        expect(
            router
                .get('/parametric/path/:var/:var2', () => {})
                .getPath({ var: 'test', var2: 'test2' }),
        ).toEqual('/parametric/path/test/test2')
        expect(
            router
                .get('/parametric/:name/:name/:name', () => {})
                .getPath({ name: ['n1', 'n2', 'n3'] }),
        ).toEqual('/parametric/n1/n2/n3')
        expect(
            router.get('/wild/*', () => {}).getPath({ '*': 'wild-var' }),
        ).toEqual('/wild/wild-var')
        expect(
            router
                .get('/wild/*/more/*', () => {})
                .getPath({ '*': ['wild-var', 'moremore'] }),
        ).toEqual('/wild/wild-var/more/moremore')
    })

    it('must return proper path handle', () => {
        const h1 = router.get('/parametric/path/:var(\\d)', () => {})
        const { getPath: pathBuilder } = h1
        expect(pathBuilder({ var: '2' })).toEqual('/parametric/path/2')
        expect(h1.getStaticPart()).toEqual('/parametric/path/')
        expect(h1.getArgs()).toEqual(['var'])
        expect(h1.isParametric).toEqual(true)
        expect(h1.generalized).toEqual('GET:/parametric/path/<VAR(\\d)>')

        const h2 = router.get('/parametric/path/:var1-:var2/*', () => {})
        expect(h2.getStaticPart()).toEqual('/parametric/path/')
        expect(h2.getArgs()).toEqual(['var1', 'var2', '*'])
        expect(h2.isWildcard).toEqual(true)
    })
})

describe('ProstoRouter ignoreTrailingSlash', () => {
    const router = new ProstoRouter<TTestHandler>({ ignoreTrailingSlash: true })
    basicRoutes.forEach((r) => router.get(r, () => r))
    parametricRoutes.forEach((r) => router.get(r.r, () => r.r))

    basicRoutes.forEach((r) => {
        it('must resolve basic ' + r + '/', () => {
            testPath(router, 'GET', r + '/', r)
        })
    })

    parametricRoutes.forEach((r) => {
        it(
            'must resolve parametric ' +
                r.check +
                '/ -> ' +
                r.r +
                ' ' +
                JSON.stringify(r.params),
            () => {
                testPath(
                    router,
                    'GET',
                    r.check + '/',
                    r.r,
                    r.params as unknown as Record<string, string | string[]>,
                )
            },
        )
    })
})

describe('ProstoRouter ignoreCase', () => {
    const router = new ProstoRouter<TTestHandler>({ ignoreCase: true })
    basicRoutes.forEach((r) => router.get(r, () => r))
    parametricRoutes.forEach((r) => router.get(r.r, () => r.r))

    basicRoutes.forEach((r) => {
        it('must resolve basic ' + r.toUpperCase(), () => {
            testPath(router, 'GET', r.toUpperCase(), r)
        })
    })

    parametricRoutes.slice(0, 3).forEach((r) => {
        it(
            'must resolve parametric ' +
                r.check.toUpperCase() +
                ' -> ' +
                r.r +
                ' ' +
                JSON.stringify(r.params),
            () => {
                testPath(
                    router,
                    'GET',
                    r.check.toUpperCase(),
                    r.r,
                    r.params as unknown as Record<string, string | string[]>,
                )
            },
        )
    })
})

describe('ProstoRouter shortcuts get, put, post...', () => {
    const methods = ['get', 'put', 'post', 'patch', 'delete', 'head', 'options']

    methods.forEach((m) => {
        it('must call ' + m, () => {
            const router = new ProstoRouter()
            // @ts-ignore
            const mock = vi
                .spyOn(router, 'registerRoute')
                .mockImplementation(() => {})
            const cb = () => 'ok'
            // @ts-ignore
            router[m]('/test', cb)

            expect(mock).toHaveBeenCalledWith(m.toUpperCase(), '/test', {}, cb)
        })
    })

    methods.forEach((m) => {
        it('must call ' + m + ' with options', () => {
            const router = new ProstoRouter()
            // @ts-ignore
            const mock = vi
                .spyOn(router, 'registerRoute')
                .mockImplementation(() => {})
            const cb = () => 'ok'
            // @ts-ignore
            router[m]('/test', {}, cb)

            expect(mock).toHaveBeenCalledWith(m.toUpperCase(), '/test', {}, cb)
        })
    })

    it('must call all', () => {
        const router = new ProstoRouter()
        // @ts-ignore
        const mock = vi
            .spyOn(router, 'registerRoute')
            .mockImplementation(() => {})
        const cb = () => 'ok'
        // @ts-ignore
        router.all('/all', {}, cb)

        expect(mock).toHaveBeenCalledTimes(7)
    })
})

describe('ProstoRouter duplicate paths', () => {
    const paths = [
        '/abcde/fghij',
        '/abcde/fghij',
        '/123params/:key',
        '/123params/:name',
    ]

    it('must allow/disable duplicate paths', () => {
        const router1 = new ProstoRouter({
            disableDuplicatePath: false,
        })
        const router2 = new ProstoRouter({
            disableDuplicatePath: true,
        })
        router1.get(paths[0], () => paths[0])
        router1.get(paths[1], () => paths[1])

        const found1 = router1.find('GET', paths[0])
        expect(found1).toBeDefined()
        if (found1) {
            expect(found1.route.handlers.length).toEqual(2)
        }

        router2.get(paths[0], () => paths[0])
        router2.get(paths[2], () => paths[2])
        expect(() => {
            router2.get(paths[1], () => paths[1])
        }).toThrowError()
        expect(() => {
            router2.get(paths[3], () => paths[3])
        }).toThrowError()
    })

    it('must ignore duplicate route with same handler', () => {
        const router1 = new ProstoRouter({
            disableDuplicatePath: false,
        })
        const handler = () => {}
        router1.get(paths[0], handler)
        router1.get(paths[1], handler)

        const found1 = router1.find('GET', paths[0])
        expect(found1).toBeDefined()
        if (found1) {
            expect(found1.route.handlers.length).toEqual(1)
            expect(found1.route.handlers[0]).toEqual(handler)
        }
    })
})

describe('ProstoRouter decode url components (find-my-way/issues/234)', () => {
    it('must parse /:param path', () => {
        const router = new ProstoRouter()
        const handler = () => {}
        router.get('/:param', handler)

        expect(
            (
                router.find('GET', '/foo%23bar') as TProstoLookupResult<
                    typeof handler
                >
            ).ctx.params,
        ).toEqual({ param: 'foo#bar' })
        expect(
            (
                router.find('GET', '/%F0%9F%8D%8C') as TProstoLookupResult<
                    typeof handler
                >
            ).ctx.params,
        ).toEqual({ param: '🍌' })
        expect(
            (
                router.find('GET', '/%F0%9F%8D%8C-foo') as TProstoLookupResult<
                    typeof handler
                >
            ).ctx.params,
        ).toEqual({ param: '🍌-foo' })
        expect(
            (
                router.find(
                    'GET',
                    '/%F0%9F%8D%8C-foo%23bar',
                ) as TProstoLookupResult<typeof handler>
            ).ctx.params,
        ).toEqual({ param: '🍌-foo#bar' })
    })
})

describe('ProstoRouter must process tricky double encoded URIs', () => {
    trickyRoutesDoubleEncoding.forEach((r) => router.get(r.r, () => r.r))

    trickyRoutesDoubleEncoding.forEach((r) => {
        it(
            'must resolve tricky double encoded ' +
                r.check +
                ' -> ' +
                r.r +
                ' ' +
                JSON.stringify(r.params),
            () => {
                testPath(
                    router,
                    'GET',
                    r.check,
                    r.r,
                    r.params as unknown as Record<string, string | string[]>,
                )
            },
        )
    })
})

describe('ProstoRouter must process empty (root) path', () => {
    router.get('/', () => 'root')
    it('must resolve root path', () => {
        testPath(router, 'GET', '/', 'root')
    })
})

describe('ProstoRouter wildcard + params', () => {
    router.get('/staticcss/*/styles/:filename.css', () => 'ok')
    router.toTree()
    it('must resolve wildcard + params path', () => {
        testPath(router, 'GET', '/staticcss/1/2/3/styles/style.css', 'ok', {
            '*': '1/2/3',
            'filename.css': 'style.css',
        })
    })
})

describe('ProstoRouter optional params', () => {
    const reg = router.get('/optional/:v1?/:v2?/:v3?', () => 'ok -> optional')
    console.log(reg)
    router.toTree()
    it('must resolve wildcard + params path', () => {
        testPath(router, 'GET', '/optional/1/2/3', 'ok -> optional', {
            v1: '1',
            v2: '2',
            v3: '3',
        })
        testPath(router, 'GET', '/optional/1/2', 'ok -> optional', {
            v1: '1',
            v2: '2',
            v3: undefined,
        })
        testPath(router, 'GET', '/optional/1/', 'ok -> optional', {
            v1: '1',
            v2: undefined,
            v3: undefined,
        })
        testPath(router, 'GET', '/optional/', 'ok -> optional', {
            v1: undefined,
            v2: undefined,
            v3: undefined,
        })
        testPath(router, 'GET', '/optional', 'ok -> optional', {
            v1: undefined,
            v2: undefined,
            v3: undefined,
        })
    })
})

describe('ProstoRouter silent', () => {
    const consoleMethods = ['info', 'log', 'warn', 'error'] as const
    afterEach(() => {
        vi.restoreAllMocks()
    })

    function spyConsole() {
        return consoleMethods.map((m) =>
            vi.spyOn(console, m).mockImplementation(() => {}),
        )
    }

    function printed(spies: ReturnType<typeof spyConsole>) {
        return spies.flatMap((s) => s.mock.calls.map((c) => String(c[0])))
    }

    const duplicateError =
        'Attempt to register duplicated path: "/dup". Duplicate paths are disabled.\n' +
        "You can enable duplicated paths removing 'disableDuplicatePath' option."

    it('writes nothing on duplicate and same-handler registrations, handlers unchanged', () => {
        const spies = spyConsole()
        const quiet = new ProstoRouter({ silent: true })
        const handler = () => {}
        quiet.get('/dup', handler)
        quiet.get('/dup', () => {})
        quiet.get('/dup', handler)
        quiet.get('/re/:id(\\d+)', handler)

        expect(printed(spies)).toEqual([])
        expect(quiet.find('GET', '/dup')!.route.handlers.length).toBe(2)
    })

    it('writes nothing before a disableDuplicatePath throw, still throws the same error', () => {
        const spies = spyConsole()
        const quiet = new ProstoRouter({
            silent: true,
            disableDuplicatePath: true,
        })
        quiet.get('/dup', () => {})

        expect(() => quiet.get('/dup', () => {})).toThrowError(duplicateError)
        expect(printed(spies)).toEqual([])
    })

    it('without silent, prints the messages', () => {
        const spies = spyConsole()
        const loud = new ProstoRouter()
        const handler = () => {}
        loud.get('/dup', handler)
        loud.get('/dup', () => {})
        loud.get('/dup', handler)
        loud.get('/re/:id(\\d+)', handler)
        const strict = new ProstoRouter({ disableDuplicatePath: true })
        strict.get('/dup', () => {})
        expect(() => strict.get('/dup', () => {})).toThrowError(duplicateError)

        const lines = printed(spies)
        for (const message of [
            'The Router Initialized',
            'Duplicate route registered GET:/dup',
            'Duplicate route with same handler ignored GET:/dup',
            'Route "/re/:id(\\d+)" uses custom regex.',
            duplicateError,
        ]) {
            expect(lines.some((l) => l.includes(message))).toBe(true)
        }
        // two start-up notices + four registration messages, all via info
        expect(spies[0]).toHaveBeenCalledTimes(6)
    })
})

describe('ProstoRouter ignoreCase: paths differing only in case are one route', () => {
    for (const ignoreTrailingSlash of [false, true]) {
        describe(`ignoreTrailingSlash: ${ignoreTrailingSlash}`, () => {
            const options: Partial<TProstoRouterOptions> = {
                silent: true,
                ignoreCase: true,
                ignoreTrailingSlash,
            }
            const slash = ignoreTrailingSlash ? '/' : ''

            it('static: one registry entry, handlers chained, found in any case', () => {
                const r = new ProstoRouter<THandler>(options)
                const h1 = r.get('/Users', () => 'A')
                const h2 = r.get('/users', () => 'B')

                expect(r.getRoutes().length).toBe(1)
                expect(r.getRoutes()[0].path).toBe('/Users')
                expect(h2.generalized).toBe(h1.generalized)
                expect(h1.generalized).toBe('GET:/Users')
                for (const path of ['/users', '/USERS', '/uSeRs' + slash]) {
                    expect(names(r.lookup('GET', path))).toEqual(['A', 'B'])
                }
            })

            it('parametric: one route, param names and values keep their case', () => {
                const r = new ProstoRouter<THandler>(options)
                const h1 = r.get('/Api/Users/:userId', () => 'A')
                const h2 = r.get('/api/users/:userId', () => 'B')

                expect(r.getRoutes().length).toBe(1)
                expect(h2.generalized).toBe(h1.generalized)
                const found = r.lookup('GET', '/API/users/AbC' + slash)
                expect(names(found)).toEqual(['A', 'B'])
                expect(found!.ctx.params).toEqual({ userId: 'AbC' })
            })

            it('wildcard: one route, the value keeps its case', () => {
                const r = new ProstoRouter<THandler>(options)
                r.get('/Files/*', () => 'A')
                r.get('/FILES/*', () => 'B')

                expect(r.getRoutes().length).toBe(1)
                const found = r.lookup('GET', '/files/Docs/A.md')
                expect(names(found)).toEqual(['A', 'B'])
                expect(found!.ctx.params).toEqual({ '*': 'Docs/A.md' })
            })

            it('the duplicate rules apply to case variants', () => {
                const r = new ProstoRouter<THandler>(options)
                const handler = () => 'A'
                r.get('/Users', handler)
                r.get('/USERS', handler)
                r.get('/Api/:id', handler)
                r.get('/api/:id', handler)
                expect(names(r.lookup('GET', '/users'))).toEqual(['A'])
                expect(names(r.lookup('GET', '/api/1'))).toEqual(['A'])

                const strict = new ProstoRouter<THandler>({
                    ...options,
                    disableDuplicatePath: true,
                })
                strict.get('/Users', handler)
                strict.get('/Api/:id', handler)
                expect(() => strict.get('/users', handler)).toThrowError(
                    'Attempt to register duplicated path: "/users"',
                )
                expect(() => strict.get('/API/:id', handler)).toThrowError(
                    'Attempt to register duplicated path: "/API/:id"',
                )
            })
        })
    }

    it('non-ASCII letters fold the way lookup compares them', () => {
        const KELVIN = String.fromCharCode(0x212a) // Kelvin sign, lower-cases to 'k'
        const r = new ProstoRouter<THandler>({
            silent: true,
            ignoreCase: true,
        })
        // static routes: the lower-cased lookup table equates it with 'k'
        r.get('/' + KELVIN, () => 'static-kelvin')
        r.get('/k', () => 'static-k')
        expect(names(r.lookup('GET', '/K'))).toEqual([
            'static-kelvin',
            'static-k',
        ])
        // parametric routes: the regex `i` flag equates 'ς' with 'Σ', but
        // keeps the Kelvin sign apart from 'k'
        r.get('/ς/:id', () => 'sigma-final')
        r.get('/Σ/:id', () => 'sigma-upper')
        r.get('/' + KELVIN + '/:id', () => 'kelvin')
        r.get('/k/:id', () => 'k')
        expect(names(r.lookup('GET', '/σ/1'))).toEqual([
            'sigma-final',
            'sigma-upper',
        ])
        expect(names(r.lookup('GET', '/' + KELVIN + '/1'))).toEqual(['kelvin'])
        expect(names(r.lookup('GET', '/K/1'))).toEqual(['k'])
    })

    it('without ignoreCase, paths differing in case stay separate routes', () => {
        const r = new ProstoRouter<THandler>({ silent: true })
        r.get('/Users', () => 'A')
        r.get('/users', () => 'B')
        r.get('/Api/:id', () => 'C')
        r.get('/api/:id', () => 'D')

        expect(r.getRoutes().length).toBe(4)
        expect(names(r.lookup('GET', '/Users'))).toEqual(['A'])
        expect(names(r.lookup('GET', '/users'))).toEqual(['B'])
        expect(names(r.lookup('GET', '/Api/1'))).toEqual(['C'])
        expect(names(r.lookup('GET', '/api/1'))).toEqual(['D'])
        expect(r.lookup('GET', '/USERS')).toBeUndefined()
    })
})

describe('ProstoRouter wildcard regex is part of the route key', () => {
    it('with and without a regex: two routes, looked up in registration order', () => {
        const r = new ProstoRouter<THandler>({ silent: true })
        const h1 = r.get('/w/*(\\d+)', () => 'digits')
        const h2 = r.get('/w/*', () => 'any')

        expect(r.getRoutes().length).toBe(2)
        expect(h1.generalized).toBe('GET:/w/*(\\d+)')
        expect(h2.generalized).toBe('GET:/w/*')
        const digits = r.lookup('GET', '/w/123')
        expect(names(digits)).toEqual(['digits'])
        expect(digits!.ctx.params).toEqual({ '*': '123' })
        const any = r.lookup('GET', '/w/abc')
        expect(names(any)).toEqual(['any'])
        expect(any!.ctx.params).toEqual({ '*': 'abc' })

        // registered first, the plain wildcard serves the digits too
        const reversed = new ProstoRouter<THandler>({ silent: true })
        reversed.get('/w/*', () => 'any')
        reversed.get('/w/*(\\d+)', () => 'digits')
        expect(reversed.getRoutes().length).toBe(2)
        expect(names(reversed.lookup('GET', '/w/123'))).toEqual(['any'])
    })

    it('an exact duplicate wildcard with a regex still chains', () => {
        const r = new ProstoRouter<THandler>({ silent: true })
        r.get('/w/*(\\d+)', () => 'A')
        r.get('/w/*(\\d+)', () => 'B')
        r.get('/f/*(\\d+).js', () => 'C')
        r.get('/f/*(\\d+).js', () => 'D')

        expect(r.getRoutes().length).toBe(2)
        expect(names(r.lookup('GET', '/w/1'))).toEqual(['A', 'B'])
        expect(names(r.lookup('GET', '/f/1.js'))).toEqual(['C', 'D'])
        expect(r.lookup('GET', '/w/abc')).toBeUndefined()

        const strict = new ProstoRouter<THandler>({
            silent: true,
            disableDuplicatePath: true,
        })
        strict.get('/w/*(\\d+)', () => 'A')
        strict.get('/w/*', () => 'B')
        expect(() => strict.get('/w/*(\\d+)', () => 'C')).toThrowError(
            'Attempt to register duplicated path: "/w/*(\\d+)"',
        )
    })

    it('wildcards without a regex keep their key', () => {
        const r = new ProstoRouter<THandler>({ silent: true })
        expect(r.get('/w/*', () => '').generalized).toBe('GET:/w/*')
        expect(r.get('/w/*.js', () => '').generalized).toBe('GET:/w/*.js')
        expect(r.get('/w/*/x/*', () => '').generalized).toBe('GET:/w/*/x/*')
        expect(r.get('*', () => '').generalized).toBe('GET:/*')
    })

    it('under ignoreCase the static text folds, the regex is compared as written', () => {
        const r = new ProstoRouter<THandler>({ silent: true, ignoreCase: true })
        r.get('/W/*([a-z]+)', () => 'A')
        r.get('/w/*([a-z]+)', () => 'B')
        r.get('/w/*([A-Z]+)', () => 'C')

        expect(r.getRoutes().length).toBe(2)
        // `i` makes both regexes match the same paths: the first route serves
        expect(names(r.lookup('GET', '/w/ABC'))).toEqual(['A', 'B'])
        expect(names(r.lookup('GET', '/W/abc'))).toEqual(['A', 'B'])
    })
})

describe('ProstoRouter optional marker is part of the route key', () => {
    for (const order of ['required first', 'optional first']) {
        it(`a param and its optional form are two reachable routes (${order})`, () => {
            const r = new ProstoRouter<THandler>({ silent: true })
            const pairs: [string, THandler][] = [
                ['/o/:v', () => 'required'],
                ['/o/:v?', () => 'optional'],
            ]
            if (order === 'optional first') pairs.reverse()
            for (const [path, handler] of pairs) r.get(path, handler)

            expect(r.getRoutes().length).toBe(2)
            const required = r.lookup('GET', '/o/x')
            expect(names(required)).toEqual(['required'])
            expect(required!.ctx.params).toEqual({ v: 'x' })
            const optional = r.lookup('GET', '/o')
            expect(names(optional)).toEqual(['optional'])
            expect(optional!.ctx.params.v).toBeUndefined()
        })

        it(`a wildcard and its optional form are two reachable routes (${order})`, () => {
            const r = new ProstoRouter<THandler>({ silent: true })
            const pairs: [string, THandler][] = [
                ['/q/*', () => 'required'],
                ['/q/*?', () => 'optional'],
            ]
            if (order === 'optional first') pairs.reverse()
            for (const [path, handler] of pairs) r.get(path, handler)

            expect(r.getRoutes().length).toBe(2)
            const required = r.lookup('GET', '/q/x/y')
            expect(names(required)).toEqual(['required'])
            expect(required!.ctx.params).toEqual({ '*': 'x/y' })
            expect(names(r.lookup('GET', '/q'))).toEqual(['optional'])
        })
    }

    it('an exact optional duplicate still chains', () => {
        const r = new ProstoRouter<THandler>({ silent: true })
        r.get('/o/:v?', () => 'A')
        r.get('/o/:v?', () => 'B')
        r.get('/q/*(\\d+)?', () => 'C')
        r.get('/q/*(\\d+)?', () => 'D')

        expect(r.getRoutes().length).toBe(2)
        expect(names(r.lookup('GET', '/o/x'))).toEqual(['A', 'B'])
        expect(names(r.lookup('GET', '/q/1'))).toEqual(['C', 'D'])

        const strict = new ProstoRouter<THandler>({
            silent: true,
            disableDuplicatePath: true,
        })
        strict.get('/o/:v', () => 'A')
        strict.get('/o/:v?', () => 'B')
        expect(() => strict.get('/o/:v?', () => 'C')).toThrowError(
            'Attempt to register duplicated path: "/o/:v?"',
        )
    })

    it('under ignoreCase the static text folds, the marker still counts', () => {
        const r = new ProstoRouter<THandler>({ silent: true, ignoreCase: true })
        r.get('/O/:v?', () => 'A')
        r.get('/o/:v?', () => 'B')
        r.get('/O/:v', () => 'C')

        expect(r.getRoutes().length).toBe(2)
        expect(names(r.lookup('GET', '/o'))).toEqual(['A', 'B'])
        expect(names(r.lookup('GET', '/O/x'))).toEqual(['C'])
    })

    it('keys: only optional routes carry the marker', () => {
        const r = new ProstoRouter<THandler>({ silent: true })
        const key = (path: string) => r.get(path, () => '').generalized
        expect(key('/o/:v')).toBe('GET:/o/<VAR([^\\/]+)>')
        expect(key('/o/:v(\\d+)')).toBe('GET:/o/<VAR(\\d+)>')
        expect(key('/o/:a-:b')).toBe('GET:/o/<VAR([^\\/]+)>-<VAR([^\\/]+)>')
        expect(key('/q/*')).toBe('GET:/q/*')
        expect(key('/q/*(\\d+)')).toBe('GET:/q/*(\\d+)')
        expect(key('/o/:v?')).toBe('GET:/o/<VAR([^\\/]+)?>')
        expect(key('/o/:v(\\d+)?')).toBe('GET:/o/<VAR(\\d+)?>')
        expect(key('/q/*?')).toBe('GET:/q/*?')
        expect(key('/q/*(\\d+)?')).toBe('GET:/q/*(\\d+)?')
    })
})

describe('ProstoRouter handle.test', () => {
    it('decodes with the package safeDecodeURIComponent when utils is omitted', () => {
        const r = new ProstoRouter({ silent: true })
        const handle = r.get('/u/:id/*', () => {})
        const params: Record<string, string | string[]> = {}
        expect(handle.test('/u/a%20b/c%2Fd', params)).toBeTruthy()
        expect(params).toEqual({ id: 'a b', '*': 'c/d' })
        expect(handle.test('/v/1', {})).toBeNull()

        // explicit utils still win
        const raw: Record<string, string | string[]> = {}
        handle.test('/u/a%20b/x', raw, {
            safeDecodeURIComponent: (v: string) => v,
        })
        expect(raw).toEqual({ id: 'a%20b', '*': 'x' })
    })
})

describe('routes that differ only in the regex of a param', () => {
    const serve = (paths: string[], url: string) => {
        const router = new ProstoRouter<() => string>({ silent: true })
        for (const path of paths) router.on('GET', path, () => path)
        return router.lookup('GET', url)?.route.handlers[0]()
    }

    it.each([
        ['(\\d+)', '7', 'x'],
        ['([a-z]+)', 'x', '7'],
        ['([\\w.-]+)', 'a-b.c', '~'],
        ['(\\d{4}|latest)', 'latest', 'old'],
        ['((?:v)?\\d+)', 'v1', 'x'],
    ])(
        'the narrow one registered first serves what it matches: %s',
        (regex, hit, miss) => {
            const narrow = `/u/:id${regex}`
            expect(serve([narrow, '/u/:slug'], `/u/${hit}`)).toBe(narrow)
            expect(serve([narrow, '/u/:slug'], `/u/${miss}`)).toBe('/u/:slug')
            expect(serve([`${narrow}/x`, '/u/:slug/x'], `/u/${hit}/x`)).toBe(
                `${narrow}/x`,
            )
            expect(serve(['/u/:slug', narrow], `/u/${hit}`)).toBe('/u/:slug')
            expect(serve([narrow, '/u/*'], `/u/${miss}/more`)).toBe('/u/*')
        },
    )

    it.each([
        '(.+)',
        '(\\D+)',
        '([.-9]+)',
        '([!-z]+)',
        '([^x]+)',
        '(\\S+)',
        '(a\\/b)',
        '([\\W]+)',
    ])('a regex that may match a slash still does: %s', (regex) => {
        const path = `/f/:rest${regex}`
        expect(serve([path], '/f/a/b') ?? serve([path], '/f/./.')).toBe(path)
    })
})

describe('line breaks in the path', () => {
    // An encoded line break is a character like any other: a wildcard that
    // does not see it lets the request pass by the route.
    const params = (path: string, url: string) => {
        const router = new ProstoRouter({ silent: true })
        router.get(path, () => path)
        return router.lookup('GET', url)?.ctx.params
    }
    it.each(['%0A', '%0D', '%E2%80%A8', '%E2%80%A9'])('%s', (encoded) => {
        const value = `a${decodeURIComponent(encoded)}b/c`
        const url = `a${encoded}b/c`
        expect(params('/s/*', `/s/${url}`)).toEqual({ '*': value })
        expect(params('/s/*?', `/s/${url}`)).toEqual({ '*': value })
        expect(params('/s/*(.*)', `/s/${url}`)).toEqual({ '*': value })
        expect(params('/s/*/end', `/s/${url}/end`)).toEqual({ '*': value })
        expect(params('*', `/${url}`)).toEqual({ '*': value })
        expect(params('/:p', `/a${encoded}b`)).toEqual({
            p: value.slice(0, -2),
        })
    })
    it('a more specific route after it still gets its own path', () => {
        const router = new ProstoRouter({ silent: true })
        router.get('/s/*', () => 'any')
        router.get('/s/private/*', () => 'private')
        const found = router.lookup('GET', '/s/private/a%0Ab')
        expect(found?.route.handlers[0](undefined)).toBe('private')
    })
})

describe('getPath() without an optional value', () => {
    it.each([
        ['/o/:id?', {}, '/o'],
        ['/o/:id?', { id: undefined }, '/o'],
        ['/o/:id?', { id: 0 }, '/o/0'],
        ['/o/:id?', { id: '' }, '/o/'],
        ['/o/*?', {}, '/o'],
        ['/:id?', {}, '/'],
        ['/v/:a/:b?/:c?', { a: 1 }, '/v/1'],
        ['/v/:a/:b?/:c?', { a: 1, b: 2 }, '/v/1/2'],
        ['/v/:a/:b?/:c?', { a: 1, b: 2, c: 3 }, '/v/1/2/3'],
        ['/r/:from-:to?', { from: 1 }, '/r/1'],
        ['/r/:from-:to?', { from: 1, to: 2 }, '/r/1-2'],
        ['/n/:n/:n?', { n: ['a'] }, '/n/a'],
    ])('%s %o', (path, params, expected) => {
        const router = new ProstoRouter({ silent: true })
        const { getPath } = router.get(path, () => path)
        expect(getPath(params as never)).toBe(expected)
        // the route finds what it built
        expect(router.lookup('GET', expected)).toBeDefined()
    })
    it('and without an argument', () => {
        const router = new ProstoRouter({ silent: true })
        expect(router.get('/o/:id?', () => 1).getPath()).toBe('/o')
    })
})
