const assert = require("node:assert/strict");
const {readFileSync} = require("node:fs");
const {join} = require("node:path");
const test = require("node:test");
const vm = require("node:vm");

const assets = join(__dirname, "../../src/goaletto/miniapp/static");
const html = readFileSync(join(assets, "index.html"), "utf8");
const css = readFileSync(join(assets, "app.css"), "utf8");

function makeElement(tag = "div", id = null) {
  const listeners = new Map();
  const children = [];
  const attributes = new Map();
  const element = {
    tagName: tag.toUpperCase(),
    id,
    hidden: false,
    disabled: false,
    open: false,
    textContent: "",
    className: "",
    value: "",
    dataset: {},
    style: {setProperty() {}},
    children,
    get childElementCount() {
      return children.length;
    },
    setAttribute(name, value) {
      attributes.set(name, String(value));
    },
    getAttribute(name) {
      return attributes.get(name) ?? null;
    },
    removeAttribute(name) {
      attributes.delete(name);
    },
    append(...nodes) {
      children.push(...nodes);
    },
    replaceChildren(...nodes) {
      children.splice(0, children.length, ...nodes);
    },
    addEventListener(type, fn) {
      if (!listeners.has(type)) listeners.set(type, []);
      listeners.get(type).push(fn);
    },
    dispatch(type, extra = {}) {
      const event = {
        type,
        target: element,
        isTrusted: true,
        preventDefault() {},
        ...extra,
      };
      for (const fn of listeners.get(type) ?? []) fn(event);
      if (type === "click" && typeof element.onclick === "function") element.onclick(event);
    },
    closest() {
      return element.dataset.screen && !element.disabled ? element : null;
    },
    focus() {},
    close() {
      element.open = false;
    },
  };
  return element;
}

function createHarness() {
  const elements = new Map();
  const register = (selector, tag = "div") => {
    const el = makeElement(tag, selector.startsWith("#") ? selector.slice(1) : null);
    elements.set(selector, el);
    return el;
  };
  for (const selector of [
    ".club", ".notice", "#status", "#refresh", "#choose", ".selection", "#selection-title",
    "#selection-note", "#offers", "#back", "#next", "#confirm", "#open-squad", "#squad-panel",
    "#player-panel", "#squad-back", "#player-back", "#open-calendar", "#calendar-panel",
    "#calendar-back", "#calendar-prev", "#calendar-next", "#open-match", "#home-live", "#open-live",
    "#home-live-badge", "#home-live-meta", "#home-live-match", "#match-panel", "#match-back",
    "#match-calendar", "#section-panel", "#club-sections", "#section-back", "#section-actions",
    "#section-note", "#section-details", "#connection-notice", "#entry-help", "#entry-stars",
    "#feedback-comment", "#feedback-text", "#notice-title", "#budget-label", "#supporters-label",
    "#capacity-label", "#squad-lineup", "#match-edit-lineup", "#development-back", "#lineup-back",
    "#training-back", "#finance-back", "#facilities-back", "#market-back", "#feedback-send",
    "#feedback-skip", "#club-name", "#club-kit", "#tier", "#budget", "#supporters", "#capacity",
    "#vip", "#live-match-panel", "#live-pitch", "#live-field", "#live-title", "#live-back",
    "#live-stat-title", "#live-mode", "#development-panel", "#development-content",
    "#development-pages", "#lineup-panel", "#training-panel", "#finance-panel",
    "#facilities-panel", "#market-panel", "#management-panel", "#management-content",
    "#management-notice", "#management-confirm", "#management-title", "#management-back",
  ]) {
    register(selector);
  }
  elements.set('meta[name="theme-color"]', {content: "#f3e8d3"});
  elements.set("#home-live", makeElement("article", "home-live"));
  elements.get("#home-live").hidden = true;

  const requests = [];
  const clickListeners = [];
  const context = vm.createContext({
    console,
    URLSearchParams,
    BigInt,
    Date,
    Intl,
    Math,
    JSON,
    Set,
    Map,
    crypto: {randomUUID: () => "00000000-0000-4000-8000-000000000001"},
    navigator: {language: "ru-RU", onLine: true},
    location: {search: ""},
    localStorage: {getItem: () => null, setItem() {}},
    setTimeout: () => 1,
    clearTimeout() {},
    requestAnimationFrame: () => 1,
    cancelAnimationFrame() {},
    AbortController: class {
      constructor() {
        this.signal = {};
      }
      abort() {}
    },
    fetch: async (path, options = {}) => {
      requests.push({path, method: options.method ?? "GET", body: options.body});
      return {
        ok: true,
        status: 200,
        headers: {get: () => null},
        json: async () => ({
          locale: "ru",
          club: {
            name: "Аврора",
            tier: 5,
            budget: "500000",
            supporters: 2500,
            stadium_capacity: 5000,
            vip: false,
            flag: "",
            kit_png: null,
            ownership_id: "11111111-1111-4111-8111-111111111111",
          },
          live_match: null,
          groups: [],
          rounds: [],
          ties: [],
          participants: [],
        }),
      };
    },
    window: {matchMedia: () => ({matches: false})},
    document: {
      hidden: false,
      visibilityState: "visible",
      documentElement: {lang: "ru"},
      querySelector(selector) {
        return elements.get(selector) ?? register(selector);
      },
      querySelectorAll() {
        return [];
      },
      createElement(tag) {
        return makeElement(tag);
      },
      addEventListener(type, handler) {
        if (type === "click") clickListeners.push(handler);
      },
    },
    Telegram: {
      WebApp: {
        initData: "user=%7B%22id%22%3A1%7D",
        ready() {},
        expand() {},
        BackButton: {show() {}, hide() {}, onClick() {}},
      },
    },
    pickerDialog: {open: false},
    lineupPicker: {open: false},
    liveCommandConfirm: {open: false},
    facilityConfirm: {open: false},
    marketConfirm: {open: false},
    lineupPanel: elements.get("#lineup-panel"),
    trainingPanel: elements.get("#training-panel"),
    financePanel: elements.get("#finance-panel"),
    facilitiesPanel: elements.get("#facilities-panel"),
    marketPanel: elements.get("#market-panel"),
    createLivePitch: () => null,
    createLiveMovement: () => () => ({ball: {x: 50, y: 31}, players: new Map(), holder: null}),
    livePitchLayout: () => new Map(),
    liveTeamColors: () => ({home: "#6f2d33", away: "#50543e"}),
    mountLiveControls() {},
    isDevelopmentView: () => false,
    isFinanceView: () => false,
    isFacilityView: () => false,
    isMarketView: () => false,
    isSettingsView: () => false,
    isStaffView: () => false,
  });
  context.window.Telegram = context.Telegram;

  for (const file of ["sections.js", "development.js", "management.js", "tournaments.js", "live.js", "app.js"]) {
    vm.runInContext(readFileSync(join(assets, file), "utf8"), context);
  }
  function click(target) {
    for (const handler of clickListeners) handler({target, isTrusted: true});
    target.dispatch("click");
  }
  return {context, elements, requests, click};
}

test("home page renders links to both Cup and Champions Cup in RU and EN", async () => {
  const {context, elements, requests, click} = createHarness();
  await new Promise((resolve) => setImmediate(resolve));
  const nav = elements.get("#club-sections");
  const mainSections = vm.runInContext("mainSections", context);
  assert(mainSections.includes("cup"));
  assert(mainSections.includes("champions"));

  context.setLocale("ru");
  assert.deepEqual(
    nav.children.filter((btn) => ["cup", "champions"].includes(btn.dataset.screen))
      .map((btn) => [btn.dataset.screen, btn.textContent]),
    [["cup", "Кубок"], ["champions", "Кубок чемпионов"]],
  );

  context.setLocale("en");
  assert.deepEqual(
    nav.children.filter((btn) => ["cup", "champions"].includes(btn.dataset.screen))
      .map((btn) => [btn.dataset.screen, btn.textContent]),
    [["cup", "Cup"], ["champions", "Champions Cup"]],
  );

  const opened = [];
  context.loadTournament = (target) => {
    opened.push({view: target.view, page: target.page});
    context.setRoute(target.view);
  };
  let returns = 0;
  context.loadHome = () => { returns++; context.setRoute("home"); };
  for (const screen of ["cup", "champions"]) {
    click(nav.children.find((btn) => btn.dataset.screen === screen));
    context.goBack();
  }
  assert.equal(returns, 2);
  assert.deepEqual(requests.filter((r) => r.path === "/api/v1/navigation")
    .map((r) => JSON.parse(r.body).screen), ["cup", "champions"]);
  assert.deepEqual(opened, [{view: "cup", page: 1}, {view: "champions", page: 1}]);
});

test("home page shows blinking live indicator and direct broadcast button only during active matches", async () => {
  assert(html.includes('id="home-live"'));
  assert(html.includes('id="open-live"'));
  assert(css.includes("@keyframes live-pulse"));
  assert(css.includes("@media (prefers-reduced-motion: no-preference)"));

  const {context, elements, requests, click} = createHarness();
  await new Promise((resolve) => setImmediate(resolve));
  const homeLive = elements.get("#home-live");
  const openLive = elements.get("#open-live");
  const badge = elements.get("#home-live-badge");
  const meta = elements.get("#home-live-meta");
  const match = elements.get("#home-live-match");

  context.renderHome({
    locale: "ru",
    club: {
      name: "Аврора",
      tier: 5,
      budget: "500000",
      supporters: 2500,
      stadium_capacity: 5000,
      vip: false,
      flag: "",
      kit_png: null,
      ownership_id: "11111111-1111-4111-8111-111111111111",
    },
    live_match: null,
  });
  assert.equal(homeLive.hidden, true);

  const fixtureId = "22222222-2222-4222-8222-222222222222";
  context.renderHome({
    locale: "ru",
    club: {
      name: "Аврора",
      tier: 5,
      budget: "500000",
      supporters: 2500,
      stadium_capacity: 5000,
      vip: false,
      flag: "",
      kit_png: null,
      ownership_id: "11111111-1111-4111-8111-111111111111",
    },
    live_match: {
      id: fixtureId,
      competition: "cup",
      home: "Аврора",
      away: "Ботофарм",
      score: [2, 1],
      status: "live",
    },
  });
  assert.equal(homeLive.hidden, false);
  assert.equal(homeLive.dataset.status, "live");
  assert.equal(badge.textContent, "LIVE");
  assert.equal(meta.textContent, "Кубок · Идёт");
  assert.equal(match.textContent, "Аврора 2:1 Ботофарм");
  assert.equal(openLive.textContent, "Трансляция");
  assert.equal(openLive.dataset.screen, "live-match");

  const visited = [];
  context.loadLiveMatch = (id) => {
    visited.push(id);
    context.setRoute("live-match", id);
  };
  let returnedHome = false;
  context.loadHome = () => {
    returnedHome = true;
  };
  click(openLive);
  assert.deepEqual(requests.filter((r) => r.path === "/api/v1/navigation")
    .map((r) => JSON.parse(r.body).screen), ["live-match"]);
  assert.deepEqual(visited, [fixtureId]);
  context.goBack();
  assert.equal(returnedHome, true);

  context.setLocale("en");
  context.renderHome({
    locale: "en",
    club: {
      name: "Aurora",
      tier: 5,
      budget: "500000",
      supporters: 2500,
      stadium_capacity: 5000,
      vip: false,
      flag: "",
      kit_png: null,
      ownership_id: "11111111-1111-4111-8111-111111111111",
    },
    live_match: {
      id: fixtureId,
      competition: "champions",
      home: "Aurora",
      away: "Botofarm",
      score: [0, 0],
      status: "paused",
    },
  });
  assert.equal(homeLive.hidden, false);
  assert.equal(homeLive.dataset.status, "paused");
  assert.equal(meta.textContent, "Champions Cup · Paused");
  assert.equal(match.textContent, "Aurora 0:0 Botofarm");
  assert.equal(openLive.textContent, "Match broadcast");
});
