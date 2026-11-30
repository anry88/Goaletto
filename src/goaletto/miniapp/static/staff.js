const staffViews = ["staff", "staff-market", "staff-card", "scout"];
const staffWords = {
  ru: {
    skill:"Квалификация", staffMarket:"Найти специалиста", role:"Должность", any:"Все должности",
    hire:"Нанять", replace:"Заменить", dismiss:"Уволить", decline:"Отклонить", employee:"В штате",
    outgoing:"Уходит", incoming:"Приходит", former:"Играл за клуб", firstOffer:"Первоочередное предложение до",
    normalWage:"Обычная зарплата", wage:"Зарплата за 4 дня", find:"Отправить на поиск",
    noScout:"В клубе нет скаута.", duration:"Длительность", position:"Позиция", days:n=>`${n} дн.`,
    search:"Поиск игроков", active:"Поиск идёт", due:"Результат ожидается", finished:"Отчёт готов",
    deadline:"Можно подписать до", cancelSearch:"Отменить поиск", noRefund:"Плата за поиск не возвращается.",
    noFindings:"Доступных игроков в этом отчёте нет.", sign:"Подписать", noCash:"Недостаточно средств.",
    physiotherapist:"Физиотерапевт", scout:"Скаут", potential:"Оценка потенциала",
    blocked:{window:"Трансферное окно откроется", capacity:"В составе нет свободного места.",
      locked:"Подписание доступно после матча."},
  },
  en: {
    skill:"Qualification", staffMarket:"Find a specialist", role:"Role", any:"All roles",
    hire:"Hire", replace:"Replace", dismiss:"Dismiss", decline:"Decline", employee:"On staff",
    outgoing:"Leaving", incoming:"Joining", former:"Played for", firstOffer:"First offer expires",
    normalWage:"Standard wage", wage:"Four-day wage", find:"Start search",
    noScout:"The club has no scout.", duration:"Duration", position:"Position", days:n=>`${n} days`,
    search:"Player search", active:"Search in progress", due:"Report due", finished:"Report completed",
    deadline:"Sign by", cancelSearch:"Cancel search", noRefund:"The search fee is non-refundable.",
    noFindings:"No players remain available in this report.", sign:"Sign", noCash:"Insufficient funds.",
    physiotherapist:"Physiotherapist", scout:"Scout", potential:"Estimated potential",
    blocked:{window:"Transfer window opens", capacity:"No open squad slot.",
      locked:"Signing opens after the match."},
  },
};

function isStaffView(view) {
  return staffViews.includes(view);
}

function validStaffRoute({view, arg, role}) {
  if (view === "staff-card") return developmentUuid.test(arg ?? "") ? {view, arg} : null;
  if (view === "staff-market" && typeof role === "string" && /^[a-z_]{3,24}$/.test(role)) {
    return {view, role};
  }
  return {view};
}

function staffRole(role) {
  return trainingWords[locale].roles[role] ?? staffWords[locale][role] ?? role;
}

function staffPerson(person) {
  return person.display_name ?? person.name;
}

function staffNavigation(view) {
  const nav = developmentElement("nav", null, "section-grid market-navigation");
  for (const target of ["staff", "staff-market", "scout"]) {
    const link = asLink(sectionTitle(target, locale), () => loadStaff({view:target}));
    if (view === target) link.setAttribute("aria-current", "page");
    nav.append(link);
  }
  return nav;
}

function staffList(data, target) {
  const l = staffWords[locale];
  managementContent.append(staffNavigation(target.view));
  if (target.view === "staff") {
    data.employed.forEach(([role, name, age, skill, status], i) => {
      const caption = [staffRole(role), `${languages[locale].age} ${age}`, `${l.skill} ${skill}/20`,
        status === "last_season" ? languages[locale].lastSeason : ""].filter(Boolean).join(" · ");
      managementContent.append(reportLink(name, caption, {view:"staff-card", arg:data.employee_ids[i]}));
    });
    managementContent.append(asLink(l.staffMarket, () => openDevelopment({view:"staff-market"})));
    return;
  }
  const roles = [...new Set(data.items.map((item) => item.offer.profile))];
  const filter = document.createElement("select");
  filter.append(new Option(l.any, ""));
  for (const role of roles) filter.append(new Option(staffRole(role), role));
  filter.value = roles.includes(target.role) ? target.role : "";
  const list = developmentElement("div");
  function showOffers() {
    const items = data.items.filter((item) => !filter.value || item.offer.profile === filter.value);
    list.replaceChildren(...items.map((item) => reportLink(staffPerson(item.person),
      [staffRole(item.offer.profile), `${item.skills[0]}/20`, formatClubMoney(item.offer.fee),
        `${l.wage} ${formatClubMoney(item.wage)}`,
        item.private_until ? `${l.firstOffer} ${trainingTime(item.private_until,data.zone)}` : ""]
        .filter(Boolean).join(" · "), {view:"staff-card", arg:item.person.id})));
    if (!items.length) list.append(developmentElement("p", navMessages[locale].empty));
  }
  filter.onchange = () => {
    setRoute(target.view, undefined, filter.value ? {role:filter.value} : {});
    showOffers();
  };
  managementContent.append(reportDetails([[navMessages[locale].available, formatClubMoney(data.available_money)]]),
    trainingField(l.role, filter), list);
  showOffers();
}

async function staffQuote(data, label) {
  const l = staffWords[locale];
  const params = data.employed ? {outgoing_id:data.person.id}
    : {incoming_id:data.person.id, quoted_fee:data.terms.fee};
  let quote;
  await sendCommand("staff.quote", params, data.ownership_id, (result) => { quote = result; },
    () => managementMessage(managementWords[locale].changed));
  if (!quote) return;
  const {outgoing, incoming} = quote.terms;
  const rows = [[l.role, staffRole(quote.role)]];
  if (outgoing) rows.push([l.outgoing, outgoing.name]);
  if (incoming) rows.push([l.incoming, incoming.name],
    [navMessages[locale].fee, formatClubMoney(incoming.fee)], [l.wage, formatClubMoney(incoming.wage)]);
  managementDialog(data, {title:label, rows, kind:"staff.confirm", params:{quote_id:quote.id},
    done:() => loadStaff({view:"staff"}, managementWords[locale].saved)});
}

function staffCard(data) {
  const l = staffWords[locale], nav = navMessages[locale];
  const header = developmentElement("div", null, "player-header");
  const portrait = developmentElement("div");
  setPortrait(portrait, data.portrait_png);
  header.append(portrait, developmentElement("p", `${staffRole(data.role)} · ${languages[locale].age} ${data.person.age}`));
  const rows = [[l.skill, `${data.terms.skill}/20`], [l.wage, formatClubMoney(data.terms.wage)]];
  if (data.employed) rows.push([l.role, l.employee]);
  else rows.push([nav.fee, formatClubMoney(data.terms.fee)]);
  if (data.terms.loyal) rows.push([l.normalWage, formatClubMoney(data.terms.normal_wage)]);
  if (data.former_club) rows.push([l.former, [data.former_club, data.former_position].filter(Boolean).join(" · ")]);
  if (data.private_until) rows.push([l.firstOffer, trainingTime(data.private_until, data.zone)]);
  managementContent.append(header, reportDetails(rows));
  if (data.terms.status === "last_season") {
    managementContent.append(developmentElement("p", languages[locale].lastSeason));
  }
  const label = data.employed ? l.dismiss : data.replacing ? l.replace : l.hire;
  if (data.employed) {
    managementContent.append(asLink(l.replace, () => openDevelopment({view:"staff-market", role:data.role})));
  }
  if (!data.employed || data.role !== "head_coach") {
    managementContent.append(asLink(label, () => staffQuote(data, label)));
  }
  if (data.private_until) managementContent.append(asLink(l.decline, () => managementDialog(data, {
    title:l.decline, rows:[[l.role, staffRole(data.role)], [staffPerson(data.person), ""]],
    kind:"staff.decline", params:{person_id:data.person.id},
    done:() => loadStaff({view:"staff-market"}, managementWords[locale].saved),
  })));
}

function scoutDialog(data, title, rows, kind, params, hint) {
  managementDialog(data, {title, rows, kind, params, hint,
    done:() => loadStaff({view:"scout"}, managementWords[locale].saved)});
}

function scoutSearch(data) {
  const l = staffWords[locale];
  const position = document.createElement("select");
  for (const key of data.positions) position.append(new Option(key, key));
  const duration = document.createElement("select");
  for (const days of Object.keys(data.search_fees)) duration.append(new Option(l.days(days), days));
  const cost = developmentElement("p");
  const action = asLink(l.find, () => scoutDialog(data, l.find, [
    [l.position, position.value], [l.duration, l.days(duration.value)],
    [navMessages[locale].fee, formatClubMoney(data.search_fees[duration.value])],
  ], "scout.start", {scout_id:data.scout.id, position:position.value, days:Number(duration.value),
    quoted_fee:Number(data.search_fees[duration.value])}, l.noRefund));
  function price() {
    const fee = BigInt(data.search_fees[duration.value]);
    action.disabled = fee > BigInt(data.money);
    cost.textContent = `${navMessages[locale].fee} ${formatClubMoney(fee)}${action.disabled ? ` · ${l.noCash}` : ""}`;
  }
  duration.onchange = price;
  price();
  return financeSection(l.search, [trainingField(l.position, position), trainingField(l.duration, duration), cost, action], true);
}

function scoutMission(data, mission) {
  const l = staffWords[locale];
  const active = mission.status === "active";
  const rows = [[l.position, mission.position], [l.duration, l.days(mission.days)],
    [navMessages[locale].fee, formatClubMoney(mission.fee)]];
  const content = [];
  if (active) {
    rows.push([l.due, trainingTime(mission.due_at, data.zone)]);
    content.push(asLink(l.cancelSearch, () => scoutDialog(data, l.cancelSearch, rows, "scout.cancel",
      {mission_id:mission.id}, l.noRefund)));
  } else {
    rows.push([l.finished, trainingTime(mission.finished_at, data.zone)],
      [l.deadline, trainingTime(mission.expires_at, data.zone)]);
    const players = data.findings.filter((item) => item.terms.mission_id === mission.id);
    if (!players.length) content.push(developmentElement("p", l.noFindings));
    for (const item of players) {
      const {person, terms} = item;
      const info = [[l.position, marketPlayerCaption(person, item.position, item.alternatives)],
        [navMessages[locale].fee, formatClubMoney(terms.fee)], [l.wage, formatClubMoney(terms.cycle_rate)],
        [l.potential, [...new Set(item.potential)].join("–") + "/20"]];
      const signing = asLink(l.sign, () => scoutDialog(data, l.sign, [[staffPerson(person), ""], ...info],
        "scout.sign", {person_id:person.id, quoted_fee:terms.fee}));
      const reason = l.blocked[data.signing_reason] ?? (BigInt(terms.fee) > BigInt(data.money) ? l.noCash : "");
      signing.disabled = Boolean(reason);
      const note = data.signing_reason === "window"
        ? `${reason} ${trainingTime(data.signing_opens, data.zone)}` : reason;
      content.push(financeSection(staffPerson(person), [reportDetails(info), marketSkillDetails(item.skills),
        signing, ...(note ? [developmentElement("p", note, "player-meta")] : []),
        asLink(l.decline, () => scoutDialog(data, l.decline, [[staffPerson(person), ""]], "scout.decline",
          {person_id:person.id})),
      ]));
    }
  }
  return financeSection(active ? l.active : l.finished, [reportDetails(rows), ...content], true);
}

function scoutScreen(data) {
  const l = staffWords[locale];
  managementContent.append(staffNavigation("scout"));
  if (data.scout) {
    managementContent.append(reportDetails([[l.scout, staffPerson(data.scout)], [l.skill, `${data.skill}/20`],
      [l.wage, formatClubMoney(data.cycle_rate)], [navMessages[locale].available, formatClubMoney(data.money)]]));
    if (!data.missions.some((mission) => mission.status === "active")) managementContent.append(scoutSearch(data));
  } else {
    managementContent.append(developmentElement("p", l.noScout),
      asLink(l.staffMarket, () => openDevelopment({view:"staff-market", role:"scout"})));
  }
  for (const mission of data.missions) managementContent.append(scoutMission(data, mission));
}

function loadStaff(destination, note = "") {
  const target = validStaffRoute(destination);
  const query = target.arg ? `?id=${target.arg}` : "";
  const title = sectionTitle(target.view === "staff-card" ? "staff" : target.view, locale);
  return request(`/api/v1/game/${target.view}${query}`, (data) => {
    managementFrame(target, target.view === "staff-card" ? staffPerson(data.person) : title, note);
    if (target.view === "staff-card") staffCard(data);
    else if (target.view === "scout") scoutScreen(data);
    else staffList(data, target);
  }, undefined, () => {
    managementFrame(target, title, navMessages[locale].error);
    managementContent.append(staffNavigation(target.view));
  });
}
