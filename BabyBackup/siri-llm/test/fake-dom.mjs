import vm from "node:vm";

/**
 * 一个够用的假网页环境，用来在 Node 里运行设置面板的网页端程序（src/web-client.mjs）。
 * 只实现它用到的那几样；没实现的接口（比如 innerHTML）程序一用就会失败，正好当成安全检查。
 */

export class FakeText {
	constructor(data) {
		this.nodeType = 3;
		this.data = data;
		this.parent = null;
	}

	get textContent() {
		return this.data;
	}
}

export class FakeElement {
	constructor(tag) {
		this.nodeType = 1;
		this.tagName = tag.toUpperCase();
		this.children = [];
		this.attrs = {};
		this.listeners = {};
		this.parent = null;
		this.disabled = false;
		this.selected = false;
		this.rawValue = "";
		this.focused = false;
	}

	append(...kids) {
		for (const kid of kids) {
			const node = typeof kid === "string" ? new FakeText(kid) : kid;
			node.parent?.detach(node);
			node.parent = this;
			this.children.push(node);
		}
	}

	detach(node) {
		this.children = this.children.filter(child => child !== node);
		node.parent = null;
	}

	replaceChildren(...kids) {
		for (const child of this.children) child.parent = null;
		this.children = [];
		this.append(...kids);
	}

	remove() {
		this.parent?.detach(this);
	}

	get firstChild() {
		return this.children[0] ?? null;
	}

	/** 和真正的网页一样，className 就是 class 属性（SVG 元素用 setAttribute 设置 class，也能读到） */
	get className() {
		return this.attrs.class ?? "";
	}

	set className(value) {
		this.attrs.class = String(value);
	}

	setAttribute(name, value) {
		this.attrs[name] = String(value);
	}

	getAttribute(name) {
		return this.attrs[name] ?? null;
	}

	addEventListener(type, listener) {
		(this.listeners[type] ??= []).push(listener);
	}

	/** 触发事件（测试里用来模拟用户操作） */
	dispatch(type, extra = {}) {
		const event = { type, target: this, currentTarget: this, preventDefault() {}, stopPropagation() {}, ...extra };
		for (const listener of this.listeners[type] ?? []) listener(event);
	}

	click() {
		if (!this.disabled) this.dispatch("click");
	}

	focus() {
		this.focused = true;
	}

	get classList() {
		const element = this;
		const names = () => new Set(element.className.split(/\s+/).filter(Boolean));
		const write = set => {
			element.className = [...set].join(" ");
		};
		return {
			contains: name => names().has(name),
			toggle(name, force) {
				const set = names();
				if (force ?? !set.has(name)) set.add(name);
				else set.delete(name);
				write(set);
			},
		};
	}

	get textContent() {
		return this.children.map(child => child.textContent).join("");
	}

	set textContent(text) {
		this.replaceChildren(String(text));
	}

	get value() {
		if (this.tagName === "SELECT") return (this.children.find(option => option.selected) ?? this.children[0])?.value ?? "";
		return this.rawValue;
	}

	set value(value) {
		if (this.tagName === "SELECT") for (const option of this.children) option.selected = option.value === value;
		else this.rawValue = String(value);
	}

	/** 子孙里满足条件的元素 */
	findAll(predicate) {
		const found = [];
		for (const child of this.children) {
			if (child.nodeType !== 1) continue;
			if (predicate(child)) found.push(child);
			found.push(...child.findAll(predicate));
		}
		return found;
	}

	/** 只支持 .类名 和 标签名 两种写法 */
	querySelector(selector) {
		const predicate = selector.startsWith(".") ? element => element.className.split(/\s+/).includes(selector.slice(1)) : element => element.tagName === selector.toUpperCase();
		return this.findAll(predicate)[0] ?? null;
	}

	hasClass(name) {
		return this.className.split(/\s+/).includes(name);
	}
}

/** 一个只有 app 和 layer 两个容器的假文档 */
export function createDocument() {
	const containers = { app: new FakeElement("div"), layer: new FakeElement("div") };
	return {
		containers,
		getElementById: id => containers[id] ?? null,
		createElement: tag => new FakeElement(tag),
		/** 带命名空间的元素（SVG 图标、进度条） */
		createElementNS: (namespace, tag) => Object.assign(new FakeElement(tag), { namespace }),
	};
}

/**
 * 在隔离的沙盒里运行网页端程序（和浏览器一样，它只能看到 document、fetch、定时器；
 * 引用了模块里的任何变量都会当场报错，这样就验证了「函数自给自足」）。
 * @param {Function|string} client 程序的函数，或它的源码文字
 * @param {{token:string,app?:string,document:object,fetch:Function,globals?:object}} env 页面环境；app 是运行在哪个代理工具里（不给就是 Surge）；globals 是页面全局上别的东西（如 siriGlass）
 */
export function runClient(client, { token, app, document, fetch, globals }) {
	const source = typeof client === "function" ? client.toString() : client;
	runPage(`(${source})(${JSON.stringify({ token, app })});`, { document, fetch, globals });
}

/**
 * 在同样的沙盒里运行一段完整的页面脚本（比如从最终页面里取出来的 <script> 内容，它自己已经带着启动调用）。
 * @param {string} script 脚本全文
 * @param {{document:object,fetch:Function,globals?:object}} env 页面环境
 */
export function runPage(script, { document, fetch, globals = {} }) {
	// 提示条的定时器不能拖住测试进程，所以用 unref 的
	const later = (callback, ms) => {
		const timer = setTimeout(callback, ms);
		timer.unref();
		return timer;
	};
	const sandbox = { document, fetch, setTimeout: later, clearTimeout, ...globals };
	vm.createContext(sandbox);
	vm.runInContext(script, sandbox);
}
