---
pubDatetime: 2026-12-15T10:00:00+08:00
title: "[译] Angular 22 来了！"
slug: angular-22-is-here
featured: false
draft: false
isTranslation: true
tags:
  - angular
  - signals
  - tooling
description: Angular Book 团队对 Angular 22 的一线解读：Signal Forms、Resource API、@angular/aria 全部稳定，OnPush 与 Fetch API 成为默认选项，新增 @Service()、debounced()、injectAsync()、WebMCP 与 Vitest 迁移工具，以及升级时需要注意的坑。
canonicalURL: https://github.com/angular-schule/website-articles/blob/main/blog/2026-06-angular22/README.md
---

> 原文：[Angular 22 is here!](https://github.com/angular-schule/website-articles/blob/main/blog/2026-06-angular22/README.md)  
> 作者：Angular Book Team（Ferdinand、Danny、Johannes）  
> 原文发布时间：2026 年 6 月 3 日

![封面图片](/blog-images/angular-22-is-here/angular22.jpg)

Angular 又有新版本了：**Angular 22** 正式发布。
这一版把好几个铺垫已久的特性送到了终点线：**Signal Forms**、**Resource API** 和 **`@angular/aria`** 全部稳定。`HttpClient` 默认切到了 Fetch API，框架还新增了 `@Service()` 装饰器。这篇就带大家过一遍这次的重点更新，以及升级时要留意的坑。

官方发布说明可以看 [Angular Blog](https://blog.angular.dev/announcing-angular-v22-c52bb83a4664)。
老项目升级继续用 `ng update`，具体步骤参考 [Angular Update Guide](https://angular.dev/update-guide)。

> 🇩🇪 本文另有德语版：[Angular 22 ist da!](https://angular-buch.com/blog/2026-06-angular22)

## TypeScript 与 Node.js 版本要求

升级 Angular 22 前先核对本地和 CI 的环境版本：

- TypeScript：`>=6.0.0 <6.1.0`
- Node.js：`^22.22.0 || ^24.13.1 || >=26.0.0`

完整的版本兼容表见 [Angular 官方文档](https://angular.dev/reference/versions)。

## 我们的新书（德语版）

2026 年 5 月底，我们的 Angular 新书正式上架（目前**仅有德语版**）。
这本全新第 1 版面向实战入门，直接基于 Angular 22 编写，后续版本同样适用，书中对新的 Signal Forms 和 Resource API 都有大篇幅讲解。

随书示例项目 [BookManager](https://bm1.angular-buch.com) 现在也已经跑在 Angular 22 上了。

## Signal Forms 正式稳定

Angular 21 以实验特性引入了 Signal Forms；半年过去，它在 Angular 22 中正式进入*稳定（stable）*状态。Angular 的表单工具箱里多了一套彻底基于 Signal 的新方案。

核心思路很直接：表单数据存在你自己维护的 signal 里，Angular 会根据数据结构自动推导出表单结构。校验规则用基于 schema 的 API 来写，比如 `required()`、`minLength()`、`validate()`。模板里的数据绑定也收口成了一个指令：`[formField]`。

```ts
import {
  schema,
  form,
  FormField,
  required,
  minLength,
} from "@angular/forms/signals";

const bookFormSchema = schema<Book>(fieldPath => {
  required(fieldPath.title);
  minLength(fieldPath.isbn, 10);
});

@Component({
  imports: [FormField],
  template: `
    <input [formField]="bookForm.title" />
    <input [formField]="bookForm.isbn" />
  `,
})
export class BookForm {
  protected readonly bookData = signal<Book>({ title: "", isbn: "" });
  protected readonly bookForm = form(this.bookData, bookFormSchema);
}
```

这套接口和概念已经定型，官方也推荐用于生产环境。长远来看，_Reactive Forms_ 和 _Template-Driven Forms_ 大概率会被 Signal Forms 逐步替代。但老项目里的 Reactive Forms 没必要一口气重写——兼容层 `@angular/forms/signals/compat` 可以让两套表单互通。自顶向下和自底向上两种迁移策略，都在 [Migration Guide](https://angular.dev/guide/forms/signals/migration) 里有详细说明。

过去几个月我们对 Signal Forms 做了大量实测，写了一个四篇系列：

- [**第 1 篇：基础入门**](https://angular-buch.com/blog/2025-10-signal-forms-part1)
- [**第 2 篇：进阶校验与 Schema 模式**](https://angular-buch.com/blog/2025-10-signal-forms-part2)
- [**第 3 篇：子表单与自定义 UI 控件**](https://angular-buch.com/blog/2025-10-signal-forms-part3)
- [**第 4 篇：元数据与无障碍处理**](https://angular-buch.com/blog/2025-12-signal-forms-part4)

新书里也专门留了三章来细讲 Signal Forms。

## Resource API 正式稳定

Angular 22 同样把 Resource API 标为*稳定*。
一个 resource 对应一份异步加载的数据，除了数据本身 `value`，它还会把 `isLoading`、`error` 等状态以 signal 的形式暴露出来。整套加载流程不用再自己管订阅、拼 loading 状态，写起来干净不少。

三个变体的区别只在 loader：

- `resource()`：接收基于 Promise 的 loader。
- `rxResource()`：用来衔接 RxJS，直接处理 Observable。
- `httpResource()`：HTTP 专用版本，底层走的还是 `HttpClient`，所有 HTTP 拦截器照常生效。

```ts
import { httpResource } from "@angular/common/http";

@Service()
export class BookStore {
  readonly selectedIsbn = signal<string | null>(null);

  readonly book = httpResource<Book>(() => {
    const isbn = this.selectedIsbn();
    return isbn ? `/api/books/${isbn}` : undefined;
  });
}
```

之前我们写过一篇专门介绍 Resource API 的文章：[**Reactive Angular: Loading Data with the Resource API**](https://angular.schule/blog/2025-05-resource-api)。随着它在 Angular 22 稳定，这套写法正式成为组件内基于 signal 加载数据的官方推荐方案。

不过写操作（POST/PUT/DELETE 等）仍然用 `HttpClient`。Resource 只适合读取数据并以 signal 暴露给视图。

## Angular ARIA 正式稳定

[`@angular/aria`](https://angular.dev/guide/aria/overview) 提供了一组指令，覆盖了常见的 [WAI-ARIA 模式](https://www.w3.org/WAI/ARIA/apg/patterns/)——从 Accordion、Combobox 到 Tabs、Tree 都有。键盘交互、ARIA 属性、焦点管理和读屏器支持都已经内置，你只需要负责 HTML 结构、样式和业务逻辑。

从 Angular 22 起，这个包也进入**稳定**状态，可以放心用在生产项目里。安装照旧走 Angular CLI：

```bash
ng add @angular/aria
```

## 新增 `@Service()` 装饰器

Angular 22 新增了 `@Service()` 装饰器，用来替代大家写惯了的 `@Injectable({ providedIn: 'root' })`。

自从 [Angular 20 取消了 `Service` 类名后缀约定](https://angular.schule/blog/2025-05-angular20) 之后，加上这个装饰器其实很顺理成章——扫一眼代码就知道这个类是个服务。

大多数场景下直接替换即可：

```ts
// 以前
import { Injectable } from "@angular/core";

@Injectable({
  providedIn: "root",
})
export class BookStore {}
```

```ts
// 现在
import { Service } from "@angular/core";

@Service()
export class BookStore {}
```

Angular CLI 用 `ng generate service` 生成服务时，现在默认也会用 `@Service()`。如果还想生成旧的 `@Injectable()`，加上 `--injectable` 参数就行：

```bash
# 使用 @Service() 装饰器
ng g service book-store

# 使用 @Injectable() 装饰器
ng g service book-store --injectable
```

和 `@Injectable()` 不同，`@Service()` 没有任何配置项，刻意保持精简。有一条限制需要注意：**用了 `@Service()` 就不能再写构造函数注入**，依赖必须通过 `inject()` 获取，否则 Angular 会直接报错。这个约束算是温柔但坚定地把大家推向函数式 DI。

如果遇到 `providedIn: 'platform'` 这类特殊场景，还是得用 `@Injectable()`，所以不用担心 `@Injectable()` 短期内会被废弃。但新写服务建议直接用 `@Service()`，代码短一点，看着也利落。

> 顺便一提：Johannes 之前在[他自己的博客](https://angular.schule/blog/2025-09-service-decorator)里把 `@Service()` 装饰器当成思想实验推演过一番，现在它真的落地了。

## 变更检测：OnPush 成为默认策略

性能方面，Angular 22 又往前迈了一大步：**所有组件默认使用 `ChangeDetectionStrategy.OnPush`**。这项改动源自社区讨论已久的 [RFC](https://github.com/angular/angular/discussions/66779)。

只要组件没有显式声明 `changeDetection`，现在都会自动走 `OnPush`。回顾这几个版本，Angular 团队的路线非常连贯：Angular 21 把 zoneless 设为默认，Signal 早已是核心响应式原语，现在细粒度变更检测也默认打开了。省掉大量无意义的变更检测后，默认性能自然更好。

如果你的项目已经全面用上了 Signal，切过来基本不会有感；很多团队这几年也一直在坚持写 `OnPush`，过渡会很平滑。

**但老项目升级时有坑要防：** 如果组件里还在 `subscribe()` 回调中直接改普通属性，又没有手动调 `markForCheck()`，界面可能会“悄悄冻住”——数据其实已经回来了，但模板就是不刷新，因为 Angular 不会再自动替你猜这里要更新。

最干净的改法是把订阅转成 Signal，比如用 `toSignal()`；也可以显式调用 `markForCheck()`，或者在模板里用 `AsyncPipe` 绑定。已经全面用 Signal 的代码通常一行都不用改。

**维护内部或开源组件库的作者更要小心**：请检查库里的组件，如果依赖旧的默认行为，记得显式加上 `changeDetection: ChangeDetectionStrategy.Eager`，避免把下游应用搞挂。顺便说一句，`Eager` 就是原来 `Default` 策略的新名字。

## HttpClient：默认改用 Fetch API

`HttpClient` 底层现在默认走浏览器原生的 Fetch API。以前必须显式配置 `withFetch()` 才会启用，否则默认还是老的 `XMLHttpRequest`。

从 Angular 21 开始 `HttpClient` 的 provider 已经自动注册，现在不用在 `app.config.ts` 里手写 `provideHttpClient()`，组件或服务里直接 `inject(HttpClient)` 就能用上 Fetch：

```ts
@Service()
export class BookStore {
  // 开箱即用，底层默认走 Fetch
  #http = inject(HttpClient);
}
```

好处很实在：SSR 兼容性更好、直接用现代浏览器 API，而且默认不再打包 XHR 分支，bundle 还能瘦一点。

但这算是一项**破坏性变更**，有一个关键限制必须知道：**`FetchBackend` 不支持上传进度事件**。如果项目里有文件上传进度条、依赖 `reportProgress: true`，就必须切回 XHR 后端——继续在 `app.config.ts` 里手动调用 `provideHttpClient(withXhr())`：

```ts
export const appConfig: ApplicationConfig = {
  providers: [provideHttpClient(withXhr())],
};
```

## 增量水合（Incremental Hydration）成为默认行为

从 Angular 19 开始，做 SSR 或预渲染的项目就能用上*增量水合*：页面不必等整个应用一口气水合完才能交互，而是只激活用户当前看到或点击到的区域，首屏可交互时间会明显缩短。

过去必须写 `provideClientHydration(withIncrementalHydration())` 才能打开。到了 Angular 22，只要 `app.config.ts` 里调用了 `provideClientHydration()`，增量水合默认就生效。

如果项目确实还需要旧行为，可以用新增的 `withNoIncrementalHydration()` 关掉。Angular CLI 也提供了迁移 schematic，帮老项目删掉多余的 `withIncrementalHydration()` 调用。

## 模板标签内部支持写注释

一个不大但日常很顺手的改进：除了传统的 HTML 注释 `<!-- ... -->`，Angular 22 现在允许**在模板元素标签内部直接写注释**。

以前一个多行写法的组件标签里，想临时注释掉某个属性、输入绑定或事件绑定，或者顺手加一句说明，非常别扭。现在模板解析器在属性之间直接接受 JavaScript 风格的单行注释 `// ...` 和多行注释 `/* ... */`：

```html
<app-book-card
  // 传入一本书作为输入
  [book]="b"
  /* 处理收到的 like 事件 */
  (like)="addLikedBook($event)"
/>
```

## 防抖 Signal：`debounced()`

这一版加入了实验性函数 **`debounced()`**，用来给 signal 做防抖——等一小段时间没有新值再更新。搜索框就是最典型的例子：用户打字的时候，不应该每敲一个键就发一次请求，而是等停顿一下再查。

以前这种需求绕不开 RxJS：得先 `toObservable()` 转成流，接上 `debounceTime()`，再 `toSignal()` 转回来。有了 `debounced()`，全程留在 Signal 里就能搞定，不用再绕一圈。

```ts
import { debounced, resource, signal } from "@angular/core";

@Component({
  /* ... */
})
export class Search {
  protected readonly query = signal("");
  protected readonly debouncedQuery = debounced(this.query, 300);

  protected readonly results = resource({
    params: () => this.debouncedQuery.value(),
    loader: ({ params }) => fetchResults(params),
  });
}
```

`debounced()` 返回的是一个 `Resource`，只在设定的等待毫秒数过后才会更新值。等待期间状态是 `loading`，更新后变成 `resolved`。除了传固定毫秒数，你也可以传一个返回 `Promise<void>` 的自定义等待函数，比如按输入长度决定不同的延迟时间。

有一点别漏掉：`debounced()` 必须在注入上下文中调用，这样 injector 销毁时 Angular 才能自动清理定时器。

另外，Signal Forms 里也配了一个对应的 schema 函数 `debounce()`，用来给异步校验器做防抖——比如避免用户每打一个字符就去调后端校验用户名是否重复。

## `injectAsync()`：按需懒加载服务

依赖注入这边还多了一个 **`injectAsync()`**，可以把服务及其依赖**懒加载**，不把它们塞进首屏 bundle。

以前想懒加载一个服务挺折腾：得先 `inject(Injector)`，再动态 `import()`，然后自己调 `Injector.get()` 解析并缓存。现在 `injectAsync()` 把这些活全包了。传一个返回动态 `import()` 的 loader 进去，调用时按 Promise 处理（比如 `async`/`await`）；Angular 会通过 DI 解析该类，并在后续调用时复用缓存。

```ts
import { Component, injectAsync, onIdle, signal } from "@angular/core";

@Component({
  /* ... */
})
export class PostEditor {
  #markdownParser = injectAsync(
    () => import("../markdown-parser").then(m => m.MarkdownParser),
    { prefetch: onIdle }
  );

  async preview() {
    const svc = await this.#markdownParser();
    // ...
  }
}
```

像 Markdown 解析器、图表库、PDF 渲染器这类大块头依赖，就不用再拖慢首屏了，真正用到那个功能时才加载。

还可以顺手配一个**预取策略**。加上 `prefetch: onIdle` 后，浏览器空闲时 Angular 会在后台把模块先拉下来。首屏包体积依然小，等用户真点开功能时文件已经在缓存里，不用干等。

## WebMCP：让 AI Agent 直接调用 Web 应用能力

Angular 22 提供了对 **[WebMCP](https://github.com/webmachinelearning/webmcp)**（Web Model Context Protocol）的实验性支持。这项新兴 Web 标准允许网页直接向浏览器里的 AI Agent 暴露结构化工具。Claude、Gemini 这类 Agent 不必再靠爬 DOM、模拟点击来硬操作页面，而是可以直接调用你声明好的工具，比如填表单、发起搜索。

Angular 把 WebMCP 接进了现有架构：工具可以注册在全局、按路由注册，也可以挂在服务或组件里。和 Signal Forms 的衔接尤其顺手——在 `form()` 里配一个 `experimentalWebMcpTool` 选项，整个表单就会连同 JSON Schema 和校验规则一起自动暴露成 WebMCP 工具。

## AI 调试接口

顺着 WebMCP 的思路，Angular 22 在开发模式下还注册了一批新的调试接口，让浏览器里的 AI Agent 可以直接查询框架内部状态。

其中最实用的是 `angular:di-graph`：Agent 可以直接拿到整个应用的依赖注入图——包括所有 element injector 和 environment injector、它们的层级关系，以及每个 injector 里挂了哪些服务。配合 AI 排查 DI 问题，或者搭自动化诊断流程时都很顺手。

## 基于 Webpack 的 Builder 正式废弃

构建工具这边，Angular 团队也划了条线：旧的 **Webpack builder**（`@angular-devkit/build-angular:browser` 和 `@angular-devkit/build-angular:dev-server`）在 Angular 22 中正式标记为 **deprecated**。

基于 esbuild 的 `application` builder 已经当了好几个版本的默认选项——构建快得多、原生支持 SSR，和 Vitest 测试运行器也配合得很好。还在用 Webpack 配置的老项目，现在最晚也该排上迁移日程了。Angular CLI 提供了自动改写 `angular.json` 的迁移脚本：

```bash
ng update @angular/cli --name use-application-builder
```

Webpack builder 计划在接下来的某个大版本中彻底移除。

## 测试：把 `fakeAsync` 迁移到 Vitest Fake Timers

Angular 21 把 Vitest 定成了默认测试运行器。迁移老单测时，早晚会撞上一个拦路虎：`@angular/core/testing` 里的 `fakeAsync()` 和 `tick()` 底层依赖 Zone.js，放在 zoneless 体系里怎么看都不合拍。Vitest 自己有一套更现代的时间控制方案：**fake timers**。

Angular 22 附带了一个 CLI schematic，能把 `fakeAsync`/`tick` 自动转成 Vitest fake timers：

```bash
ng generate @schematics/angular:fake-async-to-vitest-fake-timers
```

它会把 `fakeAsync` 包装替换成 `vi.useFakeTimers()`，把 `tick(...)` 转成 `vi.advanceTimersByTime(...)`，并顺手整理好 import。Vitest 各种 timer API 的细节，以及这个 schematic 哪些边界情况处理不了，我们在 [Vitest 迁移指南](https://angular.schule/blog/2025-11-migrate-to-vitest#asynchrony-without-zonejs-using-vitest-timers) 里专门拆解过。

## 其他值得留意的更新

完整变更可以看 [Angular](https://github.com/angular/angular/releases) 和 [Angular CLI](https://github.com/angular/angular-cli/releases) 的 release notes，这里挑几条实用的：

- **默认开启严格模板检查**：Angular 编译器现在默认启用 `strictTemplates`。用 `ng new` 新建项目时，`tsconfig.json` 里不再显式写入 `"strictTemplates": true`，但它已经隐式生效（见 [commit](https://github.com/angular/angular-cli/commit/f98cc82eb0f46986e61b4f94b57dcd36e4eaf215)）。
- **动态模块的 SRI（子资源完整性）**：`@angular/build` 会自动为懒加载模块和 `injectAsync()` 生成带 SRI hash 的 import map，用来校验动态加载的 JS 模块有没有被篡改（见 [commit](https://github.com/angular/angular-cli/commit/58c7c7a9d80fc6af5cf8b82a6d87f1d3cf3808c6)）。
- **支持在 Shadow Root 内启动应用**：Angular 应用现在可以直接 bootstrap 到 Shadow DOM 树里，对以 Web Component 形式嵌入宿主页面的微前端很实用（见 [commit](https://github.com/angular/angular/commit/cdda51a3b2f48d5623acef0c6f54afb7af921b58)）。
- **Resource 的 SSR 缓存**：新增 `transferCacheKey` 选项，可以通过 `TransferState` 把 `resource()` / `rxResource()` 在服务端拿到的数据直接传给客户端，避免水合后重复请求（见 [commit](https://github.com/angular/angular/commit/5a7c1e62dc2a4fa199b85150eca66914c107a6f4)）。

## 下几个版本可以期待什么

有两个呼声很高的特性这次没赶上发车，已经排在后续版本的路线图里：

### 支持回写的 `linkedSignal`

`linkedSignal()` 将增加可选的 `set` 函数，让你自定义写入逻辑——不是直接覆写派生值本身，而是把写操作导回源头数据。[对应 commit](https://github.com/angular/angular/commit/124ba10ead58c9f93b0b74c4102022c4674db1f5) 用摄氏度（真相源）和华氏度（派生 `linkedSignal`）举了个很直观的例子：

```typescript
const tempC = signal(0);
const tempF = linkedSignal(() => (tempC() * 9) / 5 + 32, {
  set: valF => tempC.set(((valF - 32) * 5) / 9),
});

tempF.set(212);
console.log(tempC()); // 100
console.log(tempF()); // 212
```

`tempC` 依然是唯一数据源，而 `tempF` 既能读也能写。

### `@boundary` 与 `@error`：模板级错误边界

在 Google I/O 2026 上，Angular 团队的 Mark Thompson 公布了新的模板语法 `@boundary` 和 `@error`。当边界内的组件在渲染时抛异常，Angular 会把错误隔离在里面，改渲染 `@error` 里的兜底内容，不至于把整个页面拖垮：

```html
<section>
  @boundary {
  <app-payment-summary />
  } @error (let err) {
  <app-payment-fallback />
  }

  <app-order-details />
  <app-checkout-button />
</section>
```

这项特性计划在 2026 年第三季度进入 Developer Preview，下一个大版本有得期待了。

---

祝大家用 Angular 22 开发愉快！如果你对新版本或者我们的书有任何问题，欢迎来信交流。

**玩得开心！  
Ferdinand、Danny & Johannes**

---

<small>**封面图**：美国加州约书亚树国家公园（Joshua Tree National Park），2019 年，Ferdinand Malcher 摄</small>
