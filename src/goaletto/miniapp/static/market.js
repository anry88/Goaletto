const marketPanel = document.querySelector("#market-panel");
const marketContent = document.querySelector("#market-content");
const marketNotice = document.querySelector("#market-notice");
const marketConfirm = document.querySelector("#market-confirm");
const marketViews = ["market", "market-own", "market-auction", "market-history", "free-agents"];

const marketWords = {
  ru: {
    back:"← Назад", auction:"Аукцион", own:"Мои лоты", history:"История сделок",
    auctions:"Аукционы", finder:"Имя игрока", position:"Позиция", any:"Все позиции", search:"Найти",
    available:"Доступно", reserved:"В резерве", roster:"Состав", closes:"Трансферное окно до",
    opens:"Трансферное окно откроется", top:"Текущая ставка", start:"Стартовая цена",
    wage:"Зарплата за период", price:"Цена", seller:"Клуб-продавец", ends:"Приём ставок до",
    leading:"Твоя ставка лидирует", pending:"Ожидает расчёта", open:"Открыт", sold:"Продан",
    expired:"Истёк без ставок", cancelled:"Отменён", bid:"Сделать ставку", withdraw:"Снять с продажи",
    sell:"Выставить игрока", sign:"Подписать игрока", empty:"Подходящих предложений нет.",
    bidBudget:"Доступно для ставки", minimum:"Минимальная ставка", amount:"Сумма",
    bidHint:"Сумма резервируется до расчёта, снятия лота или новой лидирующей ставки.",
    cancel:"Отмена", confirm:"Подтвердить", stale:"Условия изменились. Обнови экран и проверь цену.",
    invalid:"Проверь сумму и доступные средства.", reload:"Обновить предложения",
    listed:"Игрок выставлен.", placed:"Ставка принята, средства зарезервированы.",
    withdrawn:"Лот снят.", signed:"Игрок подписан.", saleHint:"Лот появится на рынке. После первой ставки снять его нельзя.",
    signHint:"Цена списывается при подписании. Зарплата начисляется за период клуба.",
    unavailable:"Для сделки нужны открытое окно, свободные средства и место в составе.",
    pick:"Выбери игрока", previous:"← Предыдущая", next:"Следующая →",
    traded:{sold:"Продажа", bought:"Покупка", signed:"Подписание", released:"Расторжение"},
    reasons:{
      no_bids:"Ставок не было.", last_season:"Игрок проводит последний сезон.",
      retired:"Игрок завершил карьеру.", ownership_changed:"Владелец клуба сменился.",
      roster_changed:"Состав изменился.", calendar_changed:"Календарь игрока изменился.",
      withdrawn:"Лот снял продавец.", funds_changed:"Сумма больше недоступна.",
    },
  },
  en: {
    back:"← Back", auction:"Auction", own:"My listings", history:"Transfer history",
    auctions:"Auctions", finder:"Player name", position:"Position", any:"All positions", search:"Search",
    available:"Available", reserved:"Reserved", roster:"Squad", closes:"Transfer window closes",
    opens:"Transfer window opens", top:"Current bid", start:"Starting price", wage:"Wage per cycle",
    price:"Price", seller:"Selling club", ends:"Bidding closes", leading:"Your bid is leading",
    pending:"Awaiting settlement", open:"Open", sold:"Sold", expired:"Expired without bids",
    cancelled:"Cancelled", bid:"Place bid", withdraw:"Withdraw listing", sell:"List player",
    sign:"Sign player", empty:"No matching offers.", bidBudget:"Available for bid", minimum:"Minimum bid",
    amount:"Amount", bidHint:"Funds stay reserved until settlement, withdrawal or a new leading bid.",
    cancel:"Cancel", confirm:"Confirm", stale:"Terms changed. Refresh before confirming the price.",
    invalid:"Check the amount and available funds.", reload:"Refresh offers",
    listed:"Player listed.", placed:"Bid accepted and funds reserved.", withdrawn:"Listing withdrawn.",
    signed:"Player signed.", saleHint:"The player will appear on the market. A listing with a bid cannot be withdrawn.",
    signHint:"The fee is charged on signing. The wage accrues over the club cycle.",
    unavailable:"The transfer window, available funds and a squad slot are required.",
    pick:"Choose a player", previous:"← Previous", next:"Next →",
    traded:{sold:"Sale", bought:"Purchase", signed:"Signing", released:"Release"},
    reasons:{
      no_bids:"There were no bids.", last_season:"The player is in their last season.",
      retired:"The player retired.", ownership_changed:"The club ownership changed.",
      roster_changed:"The squad changed.", calendar_changed:"The player's calendar changed.",
      withdrawn:"The seller withdrew the listing.", funds_changed:"The funds are no longer available.",
    },
  },
};

function isMarketView(view) {
  return marketViews.includes(view);
}

function validMarketRoute({view, arg, page, query, position}) {
  if (view === "market-auction") {
    return typeof arg === "string" && developmentUuid.test(arg) ? {view, arg} : null;
  }
  return {view, page: Number.isInteger(page) && page >= 0 && page <= 9999 ? page : 0,
    query: typeof query === "string" ? query.trim().slice(0, 80) : "",
    position: typeof position === "string" && /^[A-Z]{2,3}$/.test(position) ? position : ""};
}

function marketAmount(value, minimum, maximum) {
  const amount = value.trim();
  if (!/^[0-9]{1,19}$/.test(amount)) return null;
  const parsed = BigInt(amount);
  return parsed < BigInt(minimum) || parsed > BigInt(maximum) ? null : parsed.toString();
}

function marketNavigation(current) {
  const l = marketWords[locale];
  const navigation = developmentElement("nav", null, "section-grid market-navigation");
  const labels = {"market":l.auctions, "free-agents":sectionTitle("free-agents", locale),
    "market-own":l.own, "market-history":l.history};
  for (const [view, label] of Object.entries(labels)) {
    const button = asLink(label, () => loadMarket({view}));
    if (view === current) button.setAttribute("aria-current", "page");
    navigation.append(button);
  }
  return navigation;
}

function marketWallet(data) {
  const l = marketWords[locale];
  const deadline = data.window_open ? data.window.closes_at : data.window.opens_at;
  return reportDetails([
    [l.available, formatClubMoney(data.available)], [l.reserved, formatClubMoney(data.reserved_amount)],
    [l.roster, String(data.roster_size) + (data.incoming ? ` + ${data.incoming}` : "")],
    [data.window_open ? l.closes : l.opens, trainingTime(deadline, data.zone)],
  ]);
}

function marketFilter(target, data) {
  const l = marketWords[locale];
  const form = developmentElement("form", null, "market-filter");
  const name = document.createElement("input");
  name.type = "search";
  name.maxLength = 80;
  name.value = target.query ?? "";
  const position = document.createElement("select");
  position.append(new Option(l.any, ""));
  data.positions.forEach((key) => position.append(new Option(key, key)));
  position.value = target.position ?? "";
  const search = developmentElement("button", l.search, "offer");
  search.type = "submit";
  form.append(trainingField(l.finder, name), trainingField(l.position, position), search);
  form.addEventListener("submit", (event) => {
    event.preventDefault();
    loadMarket({...target, query:name.value.trim(), position:position.value, page:0});
  });
  return form;
}

function marketPages(target, data) {
  const l = marketWords[locale];
  const pages = developmentElement("div", null, "calendar-nav");
  if (data.page > 0) pages.append(asLink(l.previous, () => loadMarket({...target,page:data.page - 1})));
  if (data.has_next || data.page + 1 < data.pages) {
    pages.append(asLink(l.next, () => loadMarket({...target,page:data.page + 1})));
  }
  return pages;
}

function marketDialog(data, {title, rows, hint = "", kind, params, result, input, done}) {
  const l = marketWords[locale];
  document.querySelector("#market-confirm-title").textContent = title;
  const body = document.querySelector("#market-confirm-content");
  const status = developmentElement("p", "", "player-meta");
  status.setAttribute("role", "status");
  const save = asLink(l.confirm, async () => {
    const payload = params();
    if (!payload) { status.textContent = l.invalid; return; }
    let outcome = null;
    await sendCommand(kind, payload, data.ownership_id, (response) => { outcome = response; },
      () => { status.textContent = l.stale; });
    if (outcome) {
      marketConfirm.close();
      if (done) await done(outcome);
      else await loadMarket(route, result);
    } else if (!connectionNotice.hidden) {
      status.textContent = connectionNotice.textContent;
    }
  });
  save.className = "action";
  body.replaceChildren(reportDetails(rows), ...(input ? [input] : []),
    ...(hint ? [developmentElement("p", hint, "player-meta")] : []), save,
    asLink(l.cancel, () => marketConfirm.close()), asLink(l.reload, () => {
      marketConfirm.close();
      loadMarket(route);
    }), status);
  marketConfirm.showModal();
}

function moneyInput(initial) {
  const input = document.createElement("input");
  input.type = "text";
  input.inputMode = "numeric";
  input.maxLength = 19;
  input.value = initial ?? "";
  return input;
}

function marketSell(data) {
  const l = marketWords[locale];
  const player = document.createElement("select");
  player.append(new Option(l.pick, ""));
  for (const p of data.sell_candidates) {
    player.append(new Option(`${p.name} · ${p.position}`, p.id));
  }
  const amount = moneyInput(data.minimum_price);
  const input = developmentElement("div");
  input.append(trainingField(l.pick, player), trainingField(l.start, amount));
  marketDialog(data, {
    title:l.sell, rows:[[l.start, formatClubMoney(data.minimum_price)]], input, hint:l.saleHint,
    kind:"market.list", params:() => {
      const price = marketAmount(amount.value, data.minimum_price, data.maximum_amount);
      return player.value && price ? {person_id:player.value, price} : null;
    }, result:l.listed,
  });
}

function marketPlayerCaption(player, position = player.position, alternatives = player.alternatives) {
  return [[position, ...alternatives].join(" / "), `${languages[locale].age} ${player.age}`].join(" · ");
}

function marketSkillDetails(skills) {
  const names = languages[locale].skillNames;
  return financeSection(languages[locale].skills, [
    reportDetails(Object.entries(skills).map(([key, value]) => [names[key], value])),
  ]);
}

function auctionState(item) {
  const l = marketWords[locale];
  return item.waiting ? l.pending : l[item.auction.status];
}

function renderMarketList(target, data) {
  const l = marketWords[locale];
  marketContent.append(marketNavigation(target.view), marketWallet(data), marketFilter(target, data));
  if (target.view === "market-own" && data.window_open && data.sell_candidates.length) {
    marketContent.append(asLink(l.sell, () => marketSell(data)));
  }
  for (const item of data.items) {
    if (target.view === "free-agents") {
      const details = financeSection(item.person.display_name, [
        developmentElement("p", marketPlayerCaption(item.person, item.position, item.alternatives), "player-meta"),
        reportDetails([[l.price, formatClubMoney(item.fee_amount)], [l.wage, formatClubMoney(item.period_wage)]]),
        marketSkillDetails(item.skills),
      ]);
      if (item.can_sign) {
        details.append(asLink(l.sign, () => marketDialog(data, {
          title:l.sign, rows:[[item.person.display_name, marketPlayerCaption(item.person, item.position, item.alternatives)],
            [l.price, formatClubMoney(item.fee_amount)], [l.wage, formatClubMoney(item.period_wage)]],
          hint:l.signHint, kind:"candidate.sign", params:() => ({person_id:item.person.id,
            quoted_fee:item.fee_amount, expected_wage:item.period_wage, expected_offer_at:item.offered_at}),
          result:l.signed,
        })));
      }
      marketContent.append(details);
    } else {
      const caption = [marketPlayerCaption(item.player), formatClubMoney(item.price),
        auctionState(item), item.leading ? l.leading : ""].filter(Boolean).join(" · ");
      marketContent.append(reportLink(item.player.display_name, caption, {view:"market-auction",arg:item.auction.id}));
    }
  }
  if (!data.items.length) marketContent.append(developmentElement("p", l.empty, "player-meta"));
  marketContent.append(marketPages(target,data));
}

function renderAuction(data) {
  const l = marketWords[locale], {item} = data, money = formatClubMoney;
  marketContent.append(
    developmentElement("p", marketPlayerCaption(item.player), "player-meta"),
    reportDetails([[l.seller,item.seller],[l.start,money(item.initial_amount)],
      [l.top,item.highest ? money(item.price) : "—"],[l.wage,money(item.period_wage)],
      [l.ends,trainingTime(item.auction.ends_at, data.zone)],[l.available,money(data.available)],
      [l.reserved,money(data.reserved_amount)]]),
    developmentElement("p", [auctionState(item), item.leading ? l.leading : "",
      l.reasons[item.auction.close_reason]].filter(Boolean).join(" · ")),
    marketSkillDetails(item.player.skills));
  if (item.player.injured_until) marketContent.append(developmentElement("p",
    `${languages[locale].injured} · ${trainingTime(item.player.injured_until,data.zone)}`, "player-meta"));
  if (item.player.last_season) marketContent.append(developmentElement("p", languages[locale].lastSeason, "player-meta"));
  if (item.can_withdraw) {
    marketContent.append(asLink(l.withdraw, () => marketDialog(data, {
      title:l.withdraw, rows:[[item.player.display_name, money(item.initial_amount)]],
      kind:"market.withdraw", params:() => ({auction_id:item.auction.id}), result:l.withdrawn,
    })));
  } else if (item.can_bid) {
    marketContent.append(asLink(l.bid, () => {
      const amount = moneyInput(item.minimum_bid);
      marketDialog(data, {
        title:l.bid, rows:[[l.minimum,money(item.minimum_bid)],[l.bidBudget,money(item.bid_budget)],
          [l.wage,money(item.period_wage)]], kind:"market.bid", input:trainingField(l.amount,amount), hint:l.bidHint,
        params:() => {
          const cap = BigInt(item.bid_budget) < BigInt(data.maximum_amount) ? item.bid_budget : data.maximum_amount;
          const bid = marketAmount(amount.value,item.minimum_bid,cap);
          return bid ? {auction_id:item.auction.id, amount:bid, expected_minimum:item.minimum_bid} : null;
        },
        done:(outcome) => loadMarket(route, outcome.accepted ? l.placed : l.reasons[outcome.reason] ?? l.stale),
      });
    }));
  } else if (!item.own && !item.waiting && item.auction.status === "open") {
    marketContent.append(developmentElement("p", l.unavailable, "player-meta"));
  }
  marketContent.append(asLink(sectionTitle("finances",locale), () => openDevelopment({view:"finances"})));
}

function renderTradeHistory(target,data) {
  const l = marketWords[locale];
  marketContent.append(marketNavigation(target.view));
  const rows = data.entries.map((entry) => [
    [l.traded[entry.kind], entry.name].filter(Boolean).join(" · "),
    `${formatClubMoney(entry.amount)} · ${trainingTime(entry.at,data.zone)}`,
  ]);
  if (rows.length) marketContent.append(reportDetails(rows));
  else marketContent.append(developmentElement("p", navMessages[locale].empty));
  marketContent.append(marketPages(target,data));
}

function loadMarket(destination, note = "") {
  const target = validMarketRoute(destination);
  if (!target) return;
  const {view,arg,page,query,position} = target;
  const l = marketWords[locale];
  const params = new URLSearchParams();
  if (arg) params.set("id",arg);
  if (page) params.set("page",page);
  if (query) params.set("q",query);
  if (position) params.set("position",position);
  const titles = {"market-auction":l.auction,"market-history":l.history,"market-own":l.own};
  const title = titles[view] ?? sectionTitle(view,locale);
  const frame = (heading, pageNumber = page) => {
    document.querySelector("#market-title").textContent = heading;
    document.querySelector("#market-back").textContent = l.back;
    marketNotice.textContent = note;
    marketNotice.hidden = !note;
    marketContent.replaceChildren();
    showPanel(marketPanel);
    setRoute(view,arg,{page:pageNumber,query,position});
  };
  return request(`/api/v1/game/${view}?${params}`, (data) => {
    frame(data.item?.player.display_name ?? title,data.page);
    if (view === "market-auction") renderAuction(data);
    else if (view === "market-history") renderTradeHistory(target,data);
    else renderMarketList(target,data);
  }, undefined, () => {
    frame(title);
    marketNotice.textContent = navMessages[locale].error;
    marketNotice.hidden = false;
  });
}
