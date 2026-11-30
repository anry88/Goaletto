const tournamentViews = ["standings", "cup", "champions", "friendly", "friendly-history", "match-detail"];
const tournamentWords = {
  ru: {
    club:"Клуб", table:["М", "Клуб", "И", "В", "Н", "П", "Мячи", "О"],
    tableNames:["Место", "Клуб", "Игры", "Победы", "Ничьи", "Поражения", "Забитые и пропущенные", "Очки"],
    group:"Группа", groups:"Группы", teams:"Участники", round:"Стадия", leg:"Матч",
    winner:"Дальше проходит", detail:"К матчу", live:"Смотреть матч", refresh:"Обновить счёт",
    kickoff:"Начало", scheduled:"Запланирован", unannounced:"Время пока не назначено",
    report:"Отчёт", final:"Финал", semifinal:"Полуфинал", quarterfinal:"Четвертьфинал",
    prelim:"Предварительный раунд", entry:"Отборочный раунд", roundOf:n=>`1/${Number(n)/2} финала`,
    own:"Твой клуб", history:"История товарищеских", find:"Найти соперника", noDays:"Свободных дат пока нет.",
    search:"Найти", query:"Название клуба", day:"Дата матча", noOpponents:"Клубы по этому запросу не найдены.",
    noTournament:"Розыгрыша пока нет.", managed:"Клуб с менеджером", bot:"Клуб без менеджера", busy:"Дата занята",
    invite:"Пригласить", book:"Назначить матч", accept:"Принять", decline:"Отклонить",
    cancel:"Отменить приглашение", incoming:"Входящие", outgoing:"Исходящие", recent:"Недавние приглашения",
    deadline:"Ответить до", opponent:"Соперник",
    statuses:{accepted:"Матч назначен", declined:"Отклонено", cancelled:"Отменено", expired:"Срок истёк"},
  },
  en: {
    club:"Club", table:["#", "Club", "P", "W", "D", "L", "Goals", "Pts"],
    tableNames:["Place", "Club", "Played", "Won", "Drawn", "Lost", "Goals for and against", "Points"],
    group:"Group", groups:"Groups", teams:"Participants", round:"Round", leg:"Leg",
    winner:"Advances", detail:"Match details", live:"Watch match", refresh:"Refresh score",
    kickoff:"Kickoff", scheduled:"Scheduled", unannounced:"Kickoff pending",
    report:"Report", final:"Final", semifinal:"Semifinal", quarterfinal:"Quarterfinal",
    prelim:"Preliminary round", entry:"Entry round", roundOf:n=>`Round of ${n}`,
    own:"Your club", history:"Friendly results", find:"Find an opponent", noDays:"No free dates yet.",
    search:"Search", query:"Club name", day:"Match date", noOpponents:"No clubs match the search.",
    noTournament:"No tournament draw yet.", managed:"Managed club", bot:"Bot club", busy:"Date unavailable",
    invite:"Invite", book:"Book match", accept:"Accept", decline:"Decline",
    cancel:"Cancel invitation", incoming:"Incoming", outgoing:"Outgoing", recent:"Recent invitations",
    deadline:"Respond by", opponent:"Opponent",
    statuses:{accepted:"Match scheduled", declined:"Declined", cancelled:"Cancelled", expired:"Expired"},
  },
};

function isTournamentView(view) {
  return tournamentViews.includes(view);
}

function validTournamentRoute({view, arg, page, day, query}) {
  const target = {view};
  if (view === "match-detail" && !developmentUuid.test(arg ?? "")) return null;
  if (["match-detail", "standings", "champions"].includes(view) && developmentUuid.test(arg ?? "")) {
    target.arg = arg;
  }
  if (["cup", "champions", "friendly-history"].includes(view)) {
    target.page = Number.isInteger(page) && page >= 1 && page <= 9999 ? page : 1;
  }
  if (view === "friendly" && typeof day === "string" && /^\d{4}-\d{2}-\d{2}$/.test(day)) {
    target.day = day;
    if (typeof query === "string") target.query = query.trim().slice(0,80);
  }
  return target;
}

function tournamentNavigation(view) {
  const nav = developmentElement("nav", null, "section-grid market-navigation");
  for (const target of ["calendar", "standings", "cup", "champions", "friendly"]) {
    const label = target === "calendar" ? languages[locale].calendar : sectionTitle(target, locale);
    const button = asLink(label, () => openDevelopment({view:target}), target);
    if (target === view) button.setAttribute("aria-current", "page");
    nav.append(button);
  }
  return nav;
}

function tournamentStage(key) {
  const l = tournamentWords[locale];
  if (!key) return "";
  if (key === "semi") return l.semifinal;
  if (key === "quarter") return l.quarterfinal;
  if (key.startsWith("entry-")) return l.entry;
  const round = /^round(?:_of_|-)(\d+)$/.exec(key);
  return round ? l.roundOf(round[1]) : l[key] ?? "";
}

function matchEventLabel(event) {
  const words = languages[locale];
  return `${event.home ?? words.unknownOpponent} ${event.score?.join(":") ?? "—"} ${event.away ?? words.unknownOpponent}`;
}

function matchEventAction(event, fromDetail = false) {
  if (!event.can_open) return null;
  const l = tournamentWords[locale];
  if (event.status === "finished" && event.own) {
    return asLink(l.report, () => openDevelopment({view:"report", arg:event.id}), "history");
  }
  if (fromDetail || !["live", "paused", "scheduled", "unannounced"].includes(event.status)) return null;
  const active = ["live", "paused"].includes(event.status);
  return asLink(active ? l.live : l.detail,
    () => openDevelopment({view:active ? "live-match" : "match-detail", arg:event.id}),
    active ? "live-match" : "match");
}

function tournamentDate(day) {
  return new Intl.DateTimeFormat(locale, {dateStyle:"medium", timeZone:"UTC"}).format(new Date(day));
}

function matchEventRows(event) {
  const l = tournamentWords[locale], words = languages[locale];
  const rows = [];
  if (event.leg && event.stage !== "final") rows.push([l.leg, event.leg]);
  rows.push([l.kickoff, event.kickoff ?? `${tournamentDate(event.day)} · ${l.unannounced}`]);
  if (event.aggregate) rows.push([words.aggregate, event.aggregate.join(":")]);
  if (event.penalties) rows.push([words.penalties, event.penalties.join(":")]);
  if (event.winner) rows.push([l.winner, event.winner]);
  return rows;
}

function renderFixtureDetail(event) {
  const l = tournamentWords[locale], words = languages[locale];
  const status = words.statuses[event.status] ?? l[event.status];
  const context = [words.competitions[event.competition], tournamentStage(event.stage), status];
  if (event.venue_name || words.venues[event.venue]) context.push(event.venue_name ?? words.venues[event.venue]);
  managementContent.append(developmentElement("p", context.filter(Boolean).join(" · "), "player-meta"),
    reportDetails(matchEventRows(event)));
  if (event.lineup_lock) {
    managementContent.append(developmentElement("p",
      event.locked ? words.lineupLocked : `${words.lineupUntil} ${event.lineup_lock}`));
    if (!event.locked && event.own) {
      managementContent.append(asLink(sectionTitle("lineup", locale), () => openDevelopment({view:"lineup"})));
    }
  }
  const action = matchEventAction(event, true);
  if (action) managementContent.append(action);
  if (event.own && event.kickoff && ["scheduled", "live", "paused"].includes(event.status)) {
    managementContent.append(asLink(liveWords[locale].view,
      () => openDevelopment({view:"live-match",arg:event.id})));
  }
}

function renderStandings(data) {
  const l = tournamentWords[locale];
  managementContent.append(tournamentNavigation("standings"));
  if (!data.table?.length) {
    managementContent.append(developmentElement("p", navMessages[locale].empty));
    return;
  }
  const wrap = developmentElement("div", null, "tournament-table");
  const table = developmentElement("table");
  const caption = `${navMessages[locale].season} ${data.archive.number} · ${navMessages[locale].level} ${data.archive.tier}`;
  const head = document.createElement("tr");
  l.table.forEach((label, index) => {
    const th = developmentElement("th", label);
    th.scope = "col";
    th.setAttribute("aria-label", l.tableNames[index]);
    head.append(th);
  });
  const thead = document.createElement("thead");
  thead.append(head);
  const body = document.createElement("tbody");
  data.table.forEach((row, index) => {
    const tr = document.createElement("tr");
    if (row.own) tr.className = "tournament-own";
    const values = [index + 1, row.name, row.played, row.won, row.drawn, row.lost,
      `${row.goals_for}:${row.goals_against}`, row.points];
    values.forEach((value, column) => {
      const cell = developmentElement(column === 1 ? "th" : "td", value);
      if (column === 1) cell.scope = "row";
      tr.append(cell);
    });
    body.append(tr);
  });
  table.append(developmentElement("caption", caption), thead, body);
  wrap.append(table);
  managementContent.append(wrap, asLink(sectionTitle("history", locale),
    () => openDevelopment({view:"history", arg:data.archive.season_id})));
}

function renderBracket(target, data) {
  const l = tournamentWords[locale];
  managementContent.append(tournamentNavigation(target.view));
  if (data.groups.length) {
    const select = document.createElement("select");
    for (const group of data.groups) {
      const label = [`${navMessages[locale].level} ${group.tier}`, `${l.group} ${group.group}`,
        `${l.teams} ${group.count}`, group.own ? l.own : ""].filter(Boolean).join(" · ");
      select.append(new Option(label, group.id));
    }
    select.value = data.active_id;
    select.onchange = () => loadTournament({view:target.view, arg:select.value});
    const members = developmentElement("ul");
    members.append(...data.participants.map((name) => developmentElement("li", name)));
    managementContent.append(trainingField(l.groups, select), financeSection(l.teams, [members]));
  }
  if (!data.rounds.length) {
    managementContent.append(developmentElement("p", l.noTournament));
    return;
  }
  const stages = document.createElement("select");
  data.rounds.forEach((key, i) => stages.append(new Option(tournamentStage(key), String(i + 1))));
  stages.value = data.page;
  stages.onchange = () => loadTournament({...target, page:Number(stages.value)});
  managementContent.append(trainingField(l.round, stages));
  for (const tie of data.ties) {
    if (!tie.legs.length) continue;
    const legs = tie.legs.map((event) => {
      const item = developmentElement("article", null, "calendar-event");
      item.append(developmentElement("strong", matchEventLabel(event)), reportDetails(matchEventRows(event)));
      const action = matchEventAction(event);
      if (action) item.append(action);
      return item;
    });
    const event = tie.legs[0];
    managementContent.append(financeSection(matchEventLabel({...event, score:null}), legs, true));
  }
}

function friendlyConfirm(data, kind, params, title, rows) {
  const l = tournamentWords[locale];
  managementDialog(data, {title, rows, kind, params, done:(result) => {
    const note = l.statuses[result.status] ?? managementWords[locale].saved;
    return loadTournament({view:"friendly"}, note);
  }});
}

function friendlySearch(target, data) {
  const l = tournamentWords[locale];
  if (!data.days.length) return developmentElement("p", l.noDays);
  const form = developmentElement("form", null, "market-filter");
  const day = document.createElement("select");
  for (const date of data.days) day.append(new Option(tournamentDate(date), date));
  if (data.days.includes(target.day)) day.value = target.day;
  const name = document.createElement("input");
  name.type = "search";
  name.maxLength = 80;
  name.required = true;
  name.value = target.query ?? "";
  const submit = developmentElement("button", l.search, "offer");
  submit.type = "submit";
  form.append(trainingField(l.day, day), trainingField(l.query, name), submit);
  form.onsubmit = (event) => {
    event.preventDefault();
    if (name.value.trim()) loadTournament({view:"friendly", day:day.value, query:name.value.trim()});
  };
  const list = [];
  if (data.opponents?.length === 0) list.push(developmentElement("p", l.noOpponents));
  for (const opponent of data.opponents ?? []) {
    const label = opponent.owned ? l.invite : l.book;
    const action = asLink(label, () => friendlyConfirm(data, opponent.owned ? "friendly.invite" : "friendly.schedule",
      {away_club_id:opponent.club_id, day:target.day}, label,
      [[l.opponent, opponent.name], [l.day, tournamentDate(target.day)]]));
    action.disabled = opponent.busy;
    const item = developmentElement("article", null, "calendar-event");
    item.append(developmentElement("strong", opponent.name),
      developmentElement("p", opponent.busy ? l.busy : opponent.owned ? l.managed : l.bot, "player-meta"), action);
    list.push(item);
  }
  const results = developmentElement("div");
  results.append(...list);
  day.onchange = () => { results.replaceChildren(); };
  return financeSection(l.find, [form, results], true);
}

function friendlyCard(data, invitation, direction) {
  const l = tournamentWords[locale];
  const heading = `${invitation.home_name} — ${invitation.away_name}`;
  const item = developmentElement("article", null, "calendar-event");
  const rows = [[l.day, tournamentDate(invitation.day)]];
  if (direction !== "recent") {
    rows.push([l.deadline, trainingTime(`${invitation.day}T00:00:00Z`, data.zone)]);
  }
  item.append(developmentElement("strong", heading), reportDetails(rows));
  if (direction === "recent") {
    item.append(developmentElement("p", l.statuses[invitation.status]));
    if (invitation.plan_id) item.append(asLink(l.detail,
      () => openDevelopment({view:"match-detail", arg:invitation.plan_id})));
  } else {
    for (const [label, accept] of direction === "incoming" ? [[l.accept,true],[l.decline,false]] : [[l.cancel,false]]) {
      item.append(asLink(label, () => friendlyConfirm(data, "friendly.respond",
        {invitation_id:invitation.id, accept}, label, [[l.club, heading], ...rows])));
    }
  }
  return item;
}

function renderFriendly(target, data) {
  const l = tournamentWords[locale];
  managementContent.append(tournamentNavigation(target.view),
    asLink(l.history, () => openDevelopment({view:"friendly-history"})));
  for (const key of ["incoming", "outgoing"]) {
    if (data[key].length) managementContent.append(financeSection(l[key],
      data[key].map((invitation) => friendlyCard(data, invitation, key)), true));
  }
  managementContent.append(friendlySearch(target, data));
  if (data.recent.length) managementContent.append(financeSection(l.recent,
    data.recent.map((invitation) => friendlyCard(data, invitation, "recent")), true));
}

function renderFriendlyHistory(target, data) {
  const l = tournamentWords[locale];
  const history = data.history;
  managementContent.append(tournamentNavigation("friendly"));
  if (!history.entries.length) managementContent.append(developmentElement("p", navMessages[locale].empty));
  for (const match of history.entries) {
    const caption = trainingTime(match.scheduled_start_at, data.zone);
    managementContent.append(match.report_available
      ? reportLink(matchScore(match), caption, {view:"report", arg:match.fixture_id})
      : developmentElement("p", `${matchScore(match)} · ${caption}`));
  }
  const pages = developmentElement("div", null, "calendar-nav");
  if (history.page > 1) pages.append(asLink(marketWords[locale].previous,
    () => loadTournament({...target, page:history.page - 1})));
  if (history.page < history.total_pages) pages.append(asLink(marketWords[locale].next,
    () => loadTournament({...target, page:history.page + 1})));
  if (pages.childElementCount) managementContent.append(pages);
}

function loadTournament(destination, note = "") {
  const target = validTournamentRoute(destination);
  const {view, arg, page, day, query} = target;
  const params = new URLSearchParams();
  if (arg) params.set("id", arg);
  if (page) params.set("page", page);
  if (day) params.set("day", day);
  if (query) params.set("q", query);
  const l = tournamentWords[locale];
  const title = view === "match-detail" ? l.detail : view === "friendly-history" ? l.history : sectionTitle(view, locale);
  return request(`/api/v1/game/${view}?${params}`, (data) => {
    managementFrame(target, view === "match-detail" ? matchEventLabel(data) : title, note);
    if (view === "standings") renderStandings(data);
    else if (view === "friendly") renderFriendly(target, data);
    else if (view === "friendly-history") renderFriendlyHistory(target, data);
    else if (view === "match-detail") renderFixtureDetail(data);
    else renderBracket(target, data);
  }, undefined, () => {
    managementFrame(target, title, navMessages[locale].error);
    managementContent.append(tournamentNavigation(view));
  });
}
