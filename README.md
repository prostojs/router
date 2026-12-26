<p align="center">
<img src="./docs/logo.png" width="100%" style="max-width: 900px">
<a  href="https://github.com/prostojs/router/blob/main/LICENSE">
    <img src="https://img.shields.io/badge/License-MIT-red?style=for-the-badge" />
</a>
</p>

# Fast and Robust URI-router for NodeJS. [![build status](https://github.com/prostojs/router/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/prostojs/router/actions/workflows/ci.yml)

This is a framework-agnostic URI router written in TypeScript. It favours matching features (regex-constrained params and wildcards, multiple wildcards per path, optional params, case-insensitive matching) while keeping a lookup well under a microsecond (about 23 ns on short routes and about 100 ns on deep ones, at 22 routes); see the [benchmark](https://github.com/prostojs/router-benchmark/tree/main/packages/router-benchmark) for how it compares with other routers.

The aim of the router is to properly parse URI and find the handler in the shortest possible time. It doesn't have any problems with url-encoded tricky URIs. It will deliver all the params in the context. It parses params and wildcards in proper manner. It allows to use complex wildcards and parameters with regex. It does not call handlers but returns handlers. You must specify the type of handler functions yourself for your use case.

### Benchmark Comparison

Benchmarked against popular routers with **full route matching AND parameter extraction** per lookup. Every router is checked to return identical matches and params before measuring, and each runs in a fresh Node.js process.
See the full benchmark [here](https://github.com/prostojs/router-benchmark/tree/main/packages/router-benchmark).

Indicative estimate, single round on a laptop: Apple M4 MacBook Air (fanless), Node.js 24.22, `@prostojs/router` 0.3.6, 1 round × 5 samples per test. Treat differences of a few percent as noise.

#### Basic benchmark (22 routes)

| Route Type | Express | find-my-way | rou3 | Hono RegExpRouter | rou3 (compiled) | **@prostojs/router** |
|------------|--------:|------------:|-----:|------------------:|----------------:|---------------------:|
| Short (2-5 segments) | 2,438 | 34,096 | 56,277 | 56,638 | **135,452** | 43,488 |
| Long (5-10 segments) | 1,144 | 11,090 | 6,537 | 8,906 | **39,335** | 9,604 |
| Mixed (50/50) | 2,177 | 28,068 | 30,704 | 53,412 | **56,940** | 29,171 |

*ops/ms — higher is better. rou3 (compiled) = `compileRouter()` from `rou3/compiler`.*

`@prostojs/router` is mid-pack: rou3's compiled mode is the fastest on every route shape, and find-my-way is ahead on long routes. `@prostojs/router` is ahead of find-my-way on short routes and far ahead of Express everywhere.

#### Scaling benchmark (short routes)

| Router | 22 routes | 50 routes | 100 routes | 200 routes |
|--------|----------:|----------:|-----------:|-----------:|
| rou3 (compiled) | 136,846 | 39,929 | 39,308 | 38,184 |
| Hono (RegExpRouter) | 56,849 | 13,751 | 11,226 | 6,990 |
| rou3 | 54,610 | 19,960 | 18,345 | 14,981 |
| **@prostojs/router** | 43,846 | 13,815 | 14,018 | 12,457 |
| find-my-way | 35,058 | 19,641 | 19,711 | 14,889 |
| Express | 2,384 | 970 | 637 | 297 |

*ops/ms on short routes — higher is better*

> **Note:** `@prostojs/router`'s short-route throughput drops most between 22 and 50 routes and stays about flat after that. On long routes it drops 1.7x from 22 to 200 routes (8,794 → 5,167 ops/ms), while find-my-way stays flat (about 10,500). Hono's SmartRouter switches from RegExpRouter to the slower TrieRouter when it cannot compile the route set (here from 100 long routes). See [RESULTS-SCALE.md](https://github.com/prostojs/router-benchmark/blob/main/packages/router-benchmark/RESULTS-SCALE.md) for all route shapes.

- [Quick Start](./README.md#quick-start)
- [Install](./README.md#install)
- [Router options](./README.md#router-options)
- [Handlers Type](./README.md#handlers-type)
- [Route specific Handler Type](./README.md#route-specific-handler-type)
- [Lookup result](./README.md#lookup-result)
- [Lookup alias](./README.md#lookup-alias)
- [Parametric routes](./README.md#parametric-routes)
- [Wildcards](./README.md#wildcards)
- [Optional Parameters](./README.md#optional-parameters)
- [Retrieving params](./README.md#retrieving-params)
- [Register routes shortcuts](./README.md#register-routes-shortcuts)
- [Register all](./README.md#register-all)
- [Path builders](./README.md#path-builders)

### Quick Start

```ts
import { ProstoRouter } from 'prosto-router'
import http from 'http'

const router = new ProstoRouter()

router.on('GET', '/api/path', () => 'ok')

const server = http.createServer((req, res) => {
    const found = router.lookup(req.method, req.url)
    if (found) {
        res.end(found.route.handlers[0]())
    } else {
        res.statusCode = 404
        res.end('404 Not Found')
    }
})
server.listen(3000, (err) => {
    if (err) return console.error(err)
    console.log('Server is listening 3000')
})
```

```ts
// `require` example
const { ProstoRouter } = require('@prostojs/router')
const http = require('http')

const router = new ProstoRouter()
```

### Install

`npm install @prostojs/router`

### Router options

```ts
const router = new ProstoRouter({
    // Ignore trailing URI slash
    // (by default = false)
    ignoreTrailingSlash: false,

    // Ignore URI case (by default = false)
    ignoreCase: false,

    // By default duplicate paths are enabled,
    // the handlers are collected into an array
    disableDuplicatePath: false,

    // Write nothing to the console
    // (by default = false)
    silent: false,

    // enables caching of mapping of
    // incoming paths to the handlers
    // which increases the speed of routing
    // (by default 0)
    cacheLimit: 50
})
```

**Duplicate paths.** Registering a path that is already registered adds its handler to that route's `handlers` array, in registration order. Registering the same handler again for the same path is ignored. With `disableDuplicatePath`, the second registration throws instead. Paths that differ only in their param names (`/users/:id` and `/users/:userId`) are the same path; the route keeps the names of its first registration. A param's or wildcard's regex is part of the path, and so is its optional marker: `/files/*(\d+)` and `/files/*` are two routes, and so are `/users/:id` and `/users/:id?`. Both `/files/…` routes match `/files/123`: the one registered first serves it, so register the narrower one first. The same goes for `/users/:id(\d+)` and `/users/:slug`. An exception is a param whose regex may match a slash or that the router cannot judge (`(.+)`, `(\D+)`, lookaheads): it is tried after the params without one.

**`ignoreCase`.** Paths that differ only in letter case (`/Users` and `/users`) are one route: duplicate paths, with the rules above. A lookup in any case finds the route. Param and wildcard values keep the case of the request URI. Param and wildcard regexes are compared as written: `:id([a-z]+)` and `:id([A-Z]+)` are two routes, and as both match the same paths, the one registered first serves them.

**`silent`.** The router writes nothing to the console: no start-up notice, no duplicate-path or custom-regex warnings, and no message before a `disableDuplicatePath` error. The error is still thrown. Lookups never write to the console. `router.toTree()` still prints, because printing is what you call it for.

### Handlers Type

```ts
type MyHandlerType = (
    req: ClientRequest,
    res: ServerResponse,
    ctx: TProstoLookupContext,
) => string
const router = new ProstoRouter<MyHandlerType>()

router.on(
    'GET',
    '/api/path',
    (req: ClientRequest, res: ServerResponse, ctx: TProstoLookupContext) =>
        'ok',
)
```

### Route specific Handler Type

```ts
interface ParamsType = {}

type MyHandlerType = (
    req: ClientRequest,
    res: ServerResponse,
    ctx: TProstoLookupContext
) => string

router.on<ParamsType, MyHandlerType>(
    'GET',
    '/api/path',
    (req: ClientRequest, res: ServerResponse, ctx: TProstoLookupContext) => 'ok'
)
```

### Lookup result

Lookup returns `TProstoLookupResult | undefined`

```ts
interface TProstoLookupResult<HandlerType> {
    route: TProstoRoute<HandlerType> // the matched route itself
    ctx: TProstoLookupContext // the lookup context
    // (contains params that were parsed from the URI)
}
```

```ts
// The real interface has more props
// I highlight here the main props
interface TProstoRoute<HandlerType> {
    // normallized path that was registered
    path: string

    // array of handlers in registration order
    handlers: HandlerType[]

    // the route has only one static segment
    // (segment is the whole url)
    isStatic: boolean

    // the route has at least one parameter
    // (it can have static segments as well)
    isParametric: boolean

    // the router has wildcard(s) and static
    // segment(s) (optionally)
    isWildcard: boolean
}
```

```ts
interface TProstoLookupContext<ParamsType = Record<string, string | string[]>> {
    params: ParamsType // parameters from parametric routes or wildcards
}
```

### Lookup alias

`router.find` works similarly to `router.lookup`

### Parametric routes

Parameter starts with `:`.
If you want to have colon in your path without defining a parameter you must escape it with backslash like so `'/api/colon\\:novar'`.
Parameters can be separated with hyphen like so `'/api/:key1-:key2'`
It's possible to specify RegExp for parameters `'/api/time/:hours(\\d{2})h:minutes(\\d{2})m'`

```ts
// simple single param
router.get('/api/vars/:key', () =>  'ok')

// two params separated with hyphen
router.get('/api/vars/:key1-:key2', () =>  'ok')

// two params with regex
router.get('/api/time/:hours(\\d{2})h:minutes(\\d{2})m', () =>  'ok')

// two params separated with slash
router.get('/api/user/:name1/:name2, () =>  'ok')

// three params with the same name (leads to an array as a value)
router.get('/api/array/:name/:name/:name, () =>  'ok')
```

**Empty values.** A param or wildcard matches one or more characters, so `/users/` does not match `/users/:id` and `/static/` does not match `/static/*`; the lookup moves on to the next route. Mark it `?` to allow its absence (the value is then `undefined`, see [Optional Parameters](./README.md#optional-parameters)), or write the regex out to accept an empty value:

```ts
router.get('/users/:id?', () => 'ok') // `/users/` and `/users`: id is undefined
router.get('/users/:id([^\\/]*)', () => 'ok') // `/users/`: id is ''
router.get('/static/*(.*)', () => 'ok') // `/static/`: '*' is ''
```

### Wildcards

Widlcard is specified with asterisk `'*'`

There are several options available:

1. It can be at the beginning of path, in the middle of the path or at the end of the path.
2. It's possible to have several wildcards.
3. It's possible to have widlcards mixed with params.
4. It's possible to pass regex to wildcard.

```ts
// the most common usage (will match all the URIs that
// start with `/static/` and have at least one more character)
router.get('/static/*', () => 'ok')

// will match all the URIs that start with `/static/`
// and end with `.js`
router.get('/static/*.js', () => 'ok')

// will match all the URIs that start with `/static/`
// and have `/test/` in the middle
router.get('/static/*/test/*', () => 'ok')

// will match all the URIs that start with `/static/[numbers]`
router.get('/static/*(\\d+)', () => 'ok')
```

**Match time.** A wildcard crosses slashes, so a path that almost matches is tried with every split between the wildcards: the time grows with the length of the path to the power of their number. Keep it to one or two wildcards per route (`/a/*/b/*/c/*/d` is open to long hostile paths), or limit the path length in front of the router. The same goes for custom regexes that can match the same text in several ways. Params without a regex are safe, and so are several of them in one path segment with the same separator (`/log/:year-:month-:day/summary`).

### Optional Parameters

A parametric (wildcard) route can include optional parameters. If you wish to define optional parameters, they should appear at the end of the route. It is not permitted to have obligatory parameters after an optional parameter, and static segments should not appear after optional parameters, except when using `-` and `/` as separators between parameters.

Optional parameters may be omitted when matching a route, and the corresponding handler will still be found.

**Note:**
A parametric route with optional parameters is treated as a wildcard during lookup, which can reduce routing performance. Please use this feature carefully.

To define a parameter (wildcard) as optional, simply add `?` at the end.

```ts
// Optional parameter
router.get('/api/vars/:optionalKey?', () => 'ok')

// Optional wildcard
router.get('/api/vars/*?', () => 'ok')

// Several optional parameters
router.get('/api/vars/:v1/:v2?/:v3?', () => 'ok')
```

In the above example, the router allows routes with optional parameters to be defined using the `?` symbol at the end of the parameter name. For instance, `/api/vars/myKey`, `/api/vars/` and `/api/vars` are all matched by the first example. Similarly, the second example allows routes like `/api/vars/param1/param2` and `/api/vars/` to be matched. Lastly, the third example permits routes with one, two, or three parameters to be matched, with any combination of parameters being optional.

An optional parameter has a value only behind its separator, and the separator may be absent together with the value. `/list/:id?` matches `/list`, `/list/` and `/list/5`, but not `/listing` or `/list-5`. `/range/:from-:to?` matches `/range/1`, `/range/1-` and `/range/1-2`.

### Retrieving params

```ts
router.get('/api/:key1-:key2/*/array/:name/:name/:name', () => 'ok')
const lookupResult = router.lookup(
    '/api/val1-val2/random/part/array/name1/name2/name3',
)
if (lookupResult) {
    console.log(lookupResult.ctx)
    // {
    //     params: {
    //         key1: 'val1',
    //         key2: 'val2',
    //         '*': 'random/part',
    //         name: ['name1', 'name2', 'name3']
    //     }
    // }
}
```

### Register routes shortcuts

```ts
router.on('GET', '/api/path', () => 'ok')
// is equal to
router.get('/api/path', () => 'ok')

router.on('POST', '/api/path', () => 'ok')
// is equal to
router.post('/api/path', () => 'ok')

// and so on
router.post('/api/path', () => 'ok')
router.put('/api/path', () => 'ok')
router.patch('/api/path', () => 'ok')
router.delete('/api/path', () => 'ok')
router.options('/api/path', () => 'ok')
router.head('/api/path', () => 'ok')
```

### Register all

```ts
router.on('*', '/api/path', () => 'ok')
// is equal to
router.all('/api/path', () => 'ok')
```

### Path builders

When you define a new route you receive a path builder for it

```js
const { getPath: pathBuilder } = router.get('/api/path', () => 'ok')
console.log(pathBuilder())
// /api/path

const { getPath: userPathBuilder } = router.get('/api/user/:name', () => 'ok')
console.log(
    userPathBuilder({
        name: 'John',
    }),
)
// /api/user/John

const { getPath: pageBuilder } = router.get('/api/list/:page?', () => 'ok')
console.log(pageBuilder())
// /api/list

const { getPath: wildcardBuilder } = router.get('/static/*', () => 'ok')
console.log(
    wildcardBuilder({
        '*': 'index.html',
    }),
)
// /static/index.html

const { getPath: multiParamsBuilder } = router.get(
    '/api/asset/:type/:type/:id',
    () => 'ok',
)
console.log(
    userPathBuilder({
        type: ['CJ', 'REV'],
        id: '443551',
    }),
)
// /api/asset/CJ/REV/443551
```

A path builder does not encode: pass `encodeURIComponent(value)` if a value can contain a slash, a space or `?`. An optional value that is missing ends the path.

```ts
// typescript example
interface MyParamsType = {
    name: string
}

const { getPath: userPathBuilder } = router.get<MyParamsType>('/api/user/:name', () => 'ok')

console.log(userPathBuilder({
    name: 'John'
}))
// /api/user/John
```

### Print tree

Print the representation of routes in tree:

```js
const router = new ProstoRouter()

router.on('GET', '/api/users', () => {})
router.on('GET', '/api/user/:id', () => {})
router.on('GET', '/api/dealers', () => {})
router.on('GET', '/api/dealer/:id', () => {})
router.on('GET', '/api/assets', () => {})
router.on('GET', '/api/assets/:type/:id', () => {})
router.on('GET', '/api/lead/a:key1-p:key2', () => {})
router.on('GET', 'static/*', () => {})
router.on('GET', 'static/*/styles/:filename.css', () => {})
router.on('GET', '*', () => {})

router.toTree()
```

<img src="./docs/router-tree.png" style="max-width: 650px">
