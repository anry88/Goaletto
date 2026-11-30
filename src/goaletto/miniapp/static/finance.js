const financePanel = document.querySelector("#finance-panel");
const financeContent = document.querySelector("#finance-content");
const financeViews = ["finances", "finance-cycles", "finance-cycle"];
const financeWords = {
  ru: {
    back: "← Назад", balance: "Баланс", available: "Доступно", reserved: "В резерве",
    debt: "Долг", arrears: "Задолженность", credit_limit: "Долговой лимит",
    forecast: "Прогноз на 4 дня", forecastNet: "Ожидаемый итог", due: "Следующий расчёт",
    assets: "Активы клуба", players: "Игроки", staff: "Штаб", stadium: "Стадион",
    academy: "Академия", construction: "Стройка", spendBlocked: "Новые покупки и ставки сейчас недоступны.",
    debtHint: "Превышение долгового лимита приводит к банкротству клуба.",
    sponsor: "Сезонный спонсор", openingBasis: "Базовые условия первого сезона",
    transitionBasis: "Условия при переходе на сезонный контракт", place: "Место в прошлом сезоне",
    tier: "Уровень лиги", supporters: "Болельщики при подписании", review: "Пересмотр после окончания сезона",
    rate: "Ставка за 4 дня", ledger: "Операции", cycles: "История расчётов", cycle: "Расчёт",
    last: "Последний расчёт", previous: "← Предыдущая", next: "Следующая →",
    posted: "Проведено", period: "Период", after: "Баланс после операции",
    reservedAfter: "Резерв после операции", arrearsAfter: "Задолженность после операции",
    cashChange: "Движение средств", reserveChange: "Изменение резерва", arrearsChange: "Изменение задолженности",
    kinds: {opening: "Начальный баланс", debt_conversion: "Перенос задолженности",
      grant: "Стартовый капитал", claim_balance: "Баланс при получении клуба", tickets: "Билеты",
      sponsor: "Спонсор", merchandise: "Мерч", player_salary: "Зарплаты игроков",
      staff_salary: "Зарплаты штаба", stadium_upkeep: "Содержание стадиона", prize: "Призовые",
      reserve: "Резерв ставки", release: "Возврат резерва", transfer_in: "Продажа игрока",
      transfer_out: "Покупка игрока", arrears_paid: "Погашение задолженности",
      scout_search: "Скаутский поиск", signing_fee: "Подписание", player_release: "Расторжение контракта",
      stadium_upgrade: "Расширение стадиона", academy_upkeep: "Содержание академии",
      academy_upgrade: "Развитие академии"},
  },
  en: {
    back: "← Back", balance: "Balance", available: "Available", reserved: "Reserved",
    debt: "Debt", arrears: "Arrears", credit_limit: "Debt limit",
    forecast: "Four-day forecast", forecastNet: "Expected net", due: "Next settlement",
    assets: "Club assets", players: "Players", staff: "Staff", stadium: "Stadium",
    academy: "Academy", construction: "Construction", spendBlocked: "Purchases and bids are currently unavailable.",
    debtHint: "Exceeding the debt limit triggers club bankruptcy.",
    sponsor: "Season sponsor", openingBasis: "Base terms for the first season",
    transitionBasis: "Terms at the transition to seasonal contracts", place: "Previous season finish",
    tier: "League tier", supporters: "Supporters at signing", review: "Review after the season ends",
    rate: "Four-day rate", ledger: "Transactions", cycles: "Settlement history", cycle: "Settlement",
    last: "Latest settlement", previous: "← Previous", next: "Next →",
    posted: "Posted", period: "Period", after: "Balance after transaction",
    reservedAfter: "Reserve after transaction", arrearsAfter: "Arrears after transaction",
    cashChange: "Cash movement", reserveChange: "Reserve change", arrearsChange: "Arrears change",
    kinds: {opening: "Opening balance", debt_conversion: "Debt converted to balance",
      grant: "Starting capital", claim_balance: "Balance on claiming the club", tickets: "Tickets",
      sponsor: "Sponsor", merchandise: "Merchandise", player_salary: "Player wages",
      staff_salary: "Staff wages", stadium_upkeep: "Stadium upkeep", prize: "Prize money",
      reserve: "Bid reserve", release: "Reserve released", transfer_in: "Player sale",
      transfer_out: "Player purchase", arrears_paid: "Arrears paid", scout_search: "Scout search",
      signing_fee: "Signing", player_release: "Player release", stadium_upgrade: "Stadium expansion",
      academy_upkeep: "Academy upkeep", academy_upgrade: "Academy upgrade"},
  },
};

function isFinanceView(view) {
  return financeViews.includes(view);
}

function validFinanceRoute({view, arg, page}) {
  if (view === "finance-cycle") {
    return typeof arg === "string" && developmentUuid.test(arg) ? {view, arg} : null;
  }
  return {view, page: Number.isInteger(page) && page >= 0 && page <= 9999 ? page : 0};
}

function formatClubMoney(value, signed = false) {
  return new Intl.NumberFormat(locale, {signDisplay: signed ? "exceptZero" : "auto"}).format(BigInt(value));
}

function financeSection(title, contents, open = false) {
  const section = developmentElement("details", null, "finance-detail");
  section.open = open;
  section.append(developmentElement("summary", title), ...contents);
  return section;
}

function financePaging(target, previous, next) {
  const l = financeWords[locale];
  const pages = developmentElement("div", null, "calendar-nav");
  if (previous) pages.append(asLink(l.previous, () => loadFinance({...target, page: target.page - 1})));
  if (next) pages.append(asLink(l.next, () => loadFinance({...target, page: target.page + 1})));
  return pages;
}

function financeMovements(entries, zone) {
  const l = financeWords[locale];
  const list = developmentElement("div", null, "finance-movements");
  if (!entries.length) list.append(developmentElement("p", navMessages[locale].empty, "player-meta"));
  for (const entry of entries) {
    const money = entry.money;
    const changes = [
      [l.cashChange, money.cash_delta], [l.reserveChange, money.reserved_delta],
      [l.arrearsChange, money.arrears_delta],
    ].filter(([, amount]) => BigInt(amount) !== 0n);
    const competition = entry.details.competition;
    const type = l.kinds[entry.kind] ?? entry.kind;
    const caption = competition ? `${type} · ${languages[locale].competitions[competition] ?? competition}` : type;
    const rows = [
      ...changes.map(([label, amount]) => [label, formatClubMoney(amount, true)]),
      [l.after, formatClubMoney(money.balance_after)],
      [l.reservedAfter, formatClubMoney(money.reserved_after)],
      [l.arrearsAfter, formatClubMoney(money.arrears_after)],
    ];
    if (entry.details.period_start && entry.details.period_end) {
      rows.push([l.period, `${trainingTime(entry.details.period_start, zone)} — ${trainingTime(entry.details.period_end, zone)}`]);
    }
    const amount = changes[0]?.[1] ?? "0";
    const section = financeSection(caption, [reportDetails(rows)]);
    const header = section.firstElementChild;
    header.replaceChildren(developmentElement("span", caption, "finance-movement-title"),
      developmentElement("span", formatClubMoney(amount, true), "finance-delta"),
      developmentElement("small", trainingTime(entry.occurred_at, zone), "player-meta"));
    list.append(section);
  }
  return list;
}

function financeSponsor(contract, zone) {
  if (!contract) return null;
  const l = financeWords[locale];
  const basis = contract.basis === "opening" ? l.openingBasis
    : contract.basis === "transition" ? l.transitionBasis : `${l.place} · ${contract.place}`;
  const terms = reportDetails([
    [l.tier, contract.tier], [l.supporters, formatClubMoney(contract.supporters)],
    [l.rate, formatClubMoney(contract.cycle_rate)], [l.review, trainingTime(contract.review_at, zone)],
  ]);
  return financeSection(l.sponsor, [developmentElement("p", basis, "player-meta"), terms]);
}

function renderFinanceSummary(data) {
  const l = financeWords[locale];
  const money = data.money;
  const total = developmentElement("div", null, "finance-total");
  total.append(developmentElement("span", l.balance), developmentElement("strong", formatClubMoney(money.balance)));
  const position = reportDetails(["available", "reserved", "debt", "credit_limit"]
    .map((key) => [l[key], formatClubMoney(money[key])]));
  financeContent.append(total, position);
  if (BigInt(money.arrears) > 0n) {
    financeContent.append(reportDetails([[l.arrears, formatClubMoney(money.arrears)]]));
  }
  if (BigInt(money.available) === 0n || BigInt(money.arrears) > 0n) {
    financeContent.append(developmentElement("p", l.spendBlocked, "player-meta"));
  }
  if (BigInt(money.debt) > 0n) financeContent.append(developmentElement("p", l.debtHint, "player-meta"));
  financeContent.append(financeSection(l.assets, [reportDetails(
    Object.entries(data.assets).map(([key, value]) => [l[key] ?? key, formatClubMoney(value)]),
  )]));
  const forecast = [
    ["sponsor", money.sponsor], ["merchandise", money.merchandise],
    ["player_salary", -BigInt(money.weekly_player_wages)], ["staff_salary", -BigInt(money.weekly_staff_wages)],
    ["stadium_upkeep", -BigInt(money.upkeep)], ["academy_upkeep", -BigInt(money.academy_upkeep)],
  ].map(([key, amount]) => [l.kinds[key], formatClubMoney(amount, true)]);
  forecast.push([l.forecastNet, formatClubMoney(money.forecast, true)]);
  if (data.due_at) forecast.push([l.due, trainingTime(data.due_at, data.zone)]);
  financeContent.append(financeSection(l.forecast, [reportDetails(forecast)], true));
  const sponsor = financeSponsor(data.sponsorship, data.zone);
  if (sponsor) financeContent.append(sponsor);
  const actions = developmentElement("div", null, "section-grid");
  if (data.last_cycle) {
    actions.append(asLink(l.last, () => openDevelopment({view: "finance-cycle", arg: data.last_cycle.id})));
  }
  actions.append(asLink(l.cycles, () => openDevelopment({view: "finance-cycles"})));
  financeContent.append(actions, developmentElement("h2", l.ledger), financeMovements(data.entries, data.zone),
    financePaging({view: "finances", page: data.page}, data.page > 0, data.page + 1 < data.pages));
}

function renderFinanceCycles(data) {
  const l = financeWords[locale];
  if (!data.entries.length) financeContent.append(developmentElement("p", navMessages[locale].empty));
  for (const item of data.entries) {
    financeContent.append(reportLink(trainingTime(item.period_end, data.zone),
      `${l.posted} · ${trainingTime(item.applied_at, data.zone)}`, {view: "finance-cycle", arg: item.id}));
  }
  financeContent.append(financePaging({view: "finance-cycles", page: data.page}, data.page > 0, data.has_next));
}

function renderFinanceCycle(data) {
  const l = financeWords[locale];
  const rows = Object.entries(data.amounts).map(([key, amount]) => {
    const value = ["sponsor", "merchandise"].includes(key) ? BigInt(amount) : -BigInt(amount);
    return [l.kinds[key], formatClubMoney(value, true)];
  });
  financeContent.append(developmentElement("p", trainingTime(data.period_end, data.zone)),
    developmentElement("p", `${l.posted} · ${trainingTime(data.applied_at, data.zone)}`, "player-meta"),
    reportDetails(rows));
  if (data.entries.length) {
    financeContent.append(developmentElement("h2", l.ledger), financeMovements(data.entries, data.zone));
  }
}

function loadFinance({view, arg, page}) {
  const l = financeWords[locale];
  const query = arg ? `id=${arg}` : `page=${page ?? 0}`;
  const title = view === "finance-cycle" ? l.cycle : view === "finance-cycles" ? l.cycles : sectionTitle(view, locale);
  const frame = (number) => {
    document.querySelector("#finance-title").textContent = title;
    document.querySelector("#finance-back").textContent = l.back;
    financeContent.replaceChildren();
    showPanel(financePanel);
    setRoute(view, arg, {page: number});
  };
  return request(`/api/v1/game/${view}?${query}`, (data) => {
    frame(data.page);
    if (view === "finances") renderFinanceSummary(data);
    else if (view === "finance-cycles") renderFinanceCycles(data);
    else renderFinanceCycle(data);
  }, undefined, () => {
    frame(page);
    financeContent.append(developmentElement("p", navMessages[locale].error, "player-meta"));
  });
}
