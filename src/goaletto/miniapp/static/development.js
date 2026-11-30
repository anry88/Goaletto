const developmentPanel = document.querySelector("#development-panel");
const developmentContent = document.querySelector("#development-content");
const developmentPages = document.querySelector("#development-pages");
const developmentWords = {
  ru: {
    back: "← Назад", previous: "← Предыдущая", next: "Следующая →",
    matches: "Матчи игрока", report: "Отчёт", matchPlayer: "Карточка игрока",
    trainingHistory: "Отчёты о тренировках", trainingReport: "Отчёт о тренировке",
    reportUnavailable: "Подробный отчёт недоступен", retired: "Завершил карьеру",
    suspension: "Дисквалификация", ownProgress: "Прогресс игроков",
    opponent: "Состав соперника", minutes: "мин", goals: "Голы", assists: "Передачи",
    saves: "Сейвы", cards: "Карточки", sub: "Вышел на замену", unused: "Не выходил",
    best: "Игрок матча", kickoffForm: "Форма перед матчем", morale: "Мораль",
    experience: "Опыт", skillGain: "Прибавка навыков", cancelled: "Тренировка отменена",
    team: "Общая подготовка", physical: "Физическая подготовка",
    low: "Лёгкая", medium: "Обычная", high: "Интенсивная",
    events: "События", goal: "Гол", yellow: "Жёлтая карточка", red: "Красная карточка",
    substitution: "Замена", automatic_substitution: "Замена из-за травмы",
    injury: "Травма", penalty_scored: "Пенальти забит", penalty_missed: "Пенальти не забит",
    stats: "Статистика", possession: "Владение", shots: "Удары", on_target: "В створ",
    corners: "Угловые", fouls: "Фолы", save: "Вратарь спасает", wide: "Мимо ворот",
    post: "Штанга", corner: "Угловой", tactic: "Смена тактики", mentality: "Смена настроя",
    instruction: "Индивидуальное указание", half_time: "Перерыв", extra_half_time: "Перерыв",
    second_half_started: "Второй тайм", extra_time_started: "Дополнительное время",
    extra_second_half_started: "Второй дополнительный тайм", penalties_started: "Серия пенальти",
    full_time: "Финальный свисток",
    sellOpen: "Продать игрока", releaseOpen: "Расторжение контракта",
    lineup: "В расстановку", sell: "Выставить на продажу", release: "Расторгнуть контракт",
    price: "Стартовая цена", minimum: "Минимум", compensation: "Компенсация",
    cancel: "Отмена", listed: "Игрок выставлен на продажу.", released: "Контракт расторгнут.",
    sellUnavailable: "Продажа недоступна. Проверьте трансферное окно и состав.",
    releaseUnavailable: "Расторжение сейчас недоступно. Проверьте состав и баланс клуба.",
  },
  en: {
    back: "← Back", previous: "← Previous", next: "Next →",
    matches: "Player matches", report: "Report", matchPlayer: "Player card",
    trainingHistory: "Training reports", trainingReport: "Training report",
    reportUnavailable: "Full report unavailable", retired: "Retired",
    suspension: "Suspension", ownProgress: "Player progress", opponent: "Opponent lineup",
    minutes: "min", goals: "Goals", assists: "Assists", saves: "Saves", cards: "Cards",
    sub: "Came on as a substitute", unused: "Did not play", best: "Player of the match",
    kickoffForm: "Form at kickoff", morale: "Morale",
    experience: "Experience", skillGain: "Skill gain", cancelled: "Training cancelled",
    team: "Team training", physical: "Fitness training", low: "Light", medium: "Normal",
    high: "Intensive", events: "Events", goal: "Goal", yellow: "Yellow card",
    red: "Red card", substitution: "Substitution", automatic_substitution: "Injury substitution",
    injury: "Injury", penalty_scored: "Penalty scored", penalty_missed: "Penalty missed",
    stats: "Stats", possession: "Possession", shots: "Shots", on_target: "On target",
    corners: "Corners", fouls: "Fouls", save: "Save", wide: "Wide", post: "Hit the post",
    corner: "Corner", tactic: "Tactics changed", mentality: "Mentality changed",
    instruction: "Player instruction", half_time: "Half-time", extra_half_time: "Half-time",
    second_half_started: "Second half", extra_time_started: "Extra time",
    extra_second_half_started: "Second half of extra time", penalties_started: "Penalty shootout",
    full_time: "Full-time",
    sellOpen: "Sell player", releaseOpen: "Contract termination",
    lineup: "Open lineup", sell: "List for sale", release: "Release player",
    price: "Starting price", minimum: "Minimum", compensation: "Compensation", cancel: "Cancel",
    listed: "Player listed for sale.", released: "Contract terminated.",
    sellUnavailable: "Listing unavailable. Check the transfer window and your squad.",
    releaseUnavailable: "Release unavailable. Check your squad and club balance.",
  },
};

const developmentViews = [
  "history", "player-history", "report", "match-player", "training-history", "training-report",
];
const developmentUuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

function isDevelopmentView(view) {
  return developmentViews.includes(view);
}

function validDevelopmentRoute({view, arg, page, person}) {
  const number = Number.isInteger(page) && page > 0 && page <= 9999 ? page : 1;
  if (view === "history" || view === "training-history") {
    if (view === "history" && arg !== undefined) {
      return typeof arg === "string" && developmentUuid.test(arg)
        ? {view, arg, page: number} : null;
    }
    return {view, page: number};
  }
  if (typeof arg !== "string" || !developmentUuid.test(arg)) return null;
  if (view === "match-player" && (typeof person !== "string" || !developmentUuid.test(person))) return null;
  const target = {view, arg};
  if (view === "match-player") target.person = person;
  if (view === "player-history") target.page = number;
  return target;
}

function openDevelopment(target) {
  if (busy) return;
  developmentTrail = [...developmentTrail.slice(-11), route];
  goTo(target);
}

function developmentElement(tag, text, className) {
  const element = document.createElement(tag);
  if (text != null) element.textContent = text;
  if (className) element.className = className;
  return element;
}

function developmentDate(iso, dateOnly = false) {
  if (!iso) return "";
  const options = dateOnly ? {dateStyle: "medium", timeZone: "UTC"}
    : {dateStyle: "medium", timeStyle: "short"};
  return new Date(iso).toLocaleString(locale, options);
}

function suspensionLabel(ban) {
  return `${developmentWords[locale].suspension} · ${languages[locale].competitions[ban.competition]}`;
}

function reportLink(title, caption, target) {
  const button = asLink(title, () => openDevelopment(target));
  button.append(developmentElement("span", caption, "player-meta"));
  return button;
}

function matchScore(match) {
  const penalties = match.penalties ? ` (${match.penalties.join(":")})` : "";
  return `${match.home_name} ${match.home_goals}:${match.away_goals}${penalties} ${match.away_name}`;
}

function matchCaption(match) {
  return [
    languages[locale].competitions[match.competition], developmentDate(match.scheduled_start_at),
  ].filter(Boolean).join(" · ");
}

function trainingCaption(training) {
  const words = developmentWords[locale];
  return [
    words[training.focus] ?? languages[locale].skillNames[training.focus] ?? training.focus,
    words[training.intensity] ?? training.intensity,
  ].filter(Boolean).join(" · ");
}

function reportDetails(rows) {
  const list = developmentElement("dl", null, "player-details");
  for (const [label, value] of rows) {
    const row = developmentElement("div");
    row.append(developmentElement("dt", label), developmentElement("dd", value));
    list.append(row);
  }
  return list;
}

function progressValue(fraction, gain, before, after) {
  const units = new Intl.NumberFormat(locale, {maximumFractionDigits: 2});
  const amount = fraction == null ? "—" : units.format(fraction / 100);
  const increase = before != null && after > before ? ` · ${before} → ${after}` : "";
  const delta = gain == null ? "" : ` (+${percent(gain / 100, 2)})`;
  return `${amount}/100${delta}${increase}`;
}

function experienceValue(before, after, gain) {
  return progressValue(
    after == null ? null : after % 10000,
    gain,
    before == null ? null : Math.floor(before / 10000),
    after == null ? null : Math.floor(after / 10000),
  );
}

function positionProgress(rows, experience, scaled) {
  const label = developmentWords[locale].experience;
  for (const [position, before, after] of experience) {
    const gain = after - before;
    if (scaled) {
      const delta = `${gain < 0 ? "" : "+"}${percent(gain / 10000, 4)}`;
      rows.push([`${label} ${position}`, `${percent(after / 10000, 4)} (${delta})`]);
    } else if (gain > 0) {
      rows.push([`${label} ${position}`, experienceValue(before, after, gain)]);
    }
  }
}

function matchProgress(player) {
  const words = developmentWords[locale];
  const names = languages[locale].skillNames;
  const rows = [];
  const saved = new Map((player.skill_progress ?? []).map(([key, ...values]) => [key, values]));
  for (const [key, gain] of player.skill_gains ?? []) {
    const [before, after, fraction] = saved.get(key) ?? [];
    if (gain && names[key]) rows.push([names[key], progressValue(fraction, gain, before, after)]);
  }
  if (player.position_experience?.length) {
    const played = new Map(player.position_minutes);
    const positions = player.position_experience.filter(([position, before, after]) =>
      after !== before || played.get(position));
    positionProgress(rows, positions, player.experience_percent);
  } else {
    const [before, after, gain] = player.global_experience ?? [null, null, player.experience_gain];
    if (gain) rows.push([words.experience, experienceValue(before, after, gain)]);
  }
  if (player.form_after != null) {
    rows.push([languages[locale].form, conditionValue(player.form_before, player.form_after, "/10")]);
  }
  return rows;
}

function conditionValue(before, after, unit = "") {
  return before != null && before !== after ? `${before} → ${after}${unit}` : `${after}${unit}`;
}

function trainingProgress(player) {
  const words = developmentWords[locale];
  const language = languages[locale];
  const rows = [];
  for (const [key, skill] of Object.entries(player.skill_progress ?? {})) {
    rows.push([language.skillNames[key] ?? key,
      progressValue(skill.progress_after, skill.gain_bps, skill.before, skill.after)]);
  }
  if (!player.skill_progress) {
    for (const [key, change] of Object.entries(player.changes ?? {})) {
      rows.push([language.skillNames[key] ?? key, progressValue(null, null, change.before, change.after)]);
    }
    if (player.gain_bps > 0) rows.push([words.skillGain, `+${percent(player.gain_bps / 100, 2)}`]);
  }
  if (player.leadership_after != null && (player.leadership_gain || player.leadership_before !== player.leadership_after)) {
    rows.push([language.skillNames.leadership,
      progressValue(player.leadership_progress?.after, player.leadership_gain,
        player.leadership_before, player.leadership_after)]);
  }
  const positionExperience = Object.entries(player.position_experience ?? {});
  if (positionExperience.length) {
    positionProgress(rows, positionExperience.map(([key, value]) => [key, value.before, value.after]),
      player.experience_policy === "position-experience-v2");
  } else if (player.experience_progress?.gain) {
    const {before, after, gain} = player.experience_progress;
    rows.push([words.experience, experienceValue(before, after, gain)]);
  } else if (player.experience_after !== player.experience_before && player.experience_after != null) {
    rows.push([words.experience, conditionValue(player.experience_before, player.experience_after)]);
  }
  if (player.form_after != null) {
    rows.push([language.form, conditionValue(player.form_before, player.form_after, "/10")]);
  }
  if (player.morale_after != null && player.morale_before !== player.morale_after) {
    rows.push([words.morale, conditionValue(player.morale_before, player.morale_after)]);
  }
  if (player.injured) rows.push([language.injured, ""]);
  return rows;
}

function matchPlayerLine(player) {
  const words = developmentWords[locale];
  const exposure = player.position_minutes?.length
    ? player.position_minutes.map(([position, minutes]) => `${position} · ${minutes} ${words.minutes}`)
    : [player.position, `${player.minutes} ${words.minutes}`];
  return [
    ...exposure,
    player.started ? "" : (player.appeared ? words.sub : words.unused),
    player.goals ? `⚽ ${player.goals}` : "",
    player.yellows ? "🟨".repeat(Math.min(player.yellows, 2)) : "",
    player.sent_off ? "🟥" : "",
  ].filter(Boolean).join(" · ");
}

function renderReports(target, data) {
  const words = developmentWords[locale];
  const training = target.view === "training-history";
  for (const entry of data.entries) {
    if (training) {
      developmentContent.append(reportLink(
        trainingCaption(entry), [developmentDate(entry.week_start, true), languages[locale].statuses[entry.status]]
          .filter(Boolean).join(" · "),
        {view: "training-report", arg: entry.id},
      ));
      continue;
    }
    const extra = entry.side ? ` · ${entry.minutes} ${words.minutes}` : "";
    const caption = matchCaption(entry) + extra;
    if (entry.report_available === false) {
      const row = developmentElement("div", matchScore(entry), "calendar-event");
      row.append(developmentElement("p", `${caption} · ${words.reportUnavailable}`, "player-meta"));
      developmentContent.append(row);
    } else {
      developmentContent.append(reportLink(matchScore(entry), caption, {view: "report", arg: entry.fixture_id}));
    }
  }
  if (!data.entries.length) developmentContent.append(developmentElement("p", navMessages[locale].empty));
  const {page} = target;
  if (page > 1) {
    developmentPages.append(asLink(words.previous, () => loadDevelopment({...target, page: page - 1})));
  }
  if (training ? data.has_next : page < data.total_pages) {
    developmentPages.append(asLink(words.next, () => loadDevelopment({...target, page: page + 1})));
  }
  if (target.view === "history") {
    for (const view of relatedSections.history) {
      developmentPages.append(asLink(sectionTitle(view, locale), () => openDevelopment({view})));
    }
  }
}

function renderMatchReport(data) {
  developmentContent.append(asLink(liveWords[locale].replay,
    () => openDevelopment({view:"live-match",arg:data.fixture_id})));
  const words = developmentWords[locale];
  developmentContent.append(developmentElement("p", matchCaption(data), "player-meta"));
  if (data.aggregate) {
    developmentContent.append(developmentElement("p",
      `${languages[locale].aggregate} ${data.aggregate.join(":")}`, "player-meta"));
  }
  if (data.player_of_match_name) {
    developmentContent.append(developmentElement("p", `${words.best} · ${data.player_of_match_name}`));
  }
  const eventList = developmentElement("ul", null, "match-events");
  for (const event of data.events) {
    if (!words[event.kind]) continue;
    const players = [event.player_name, event.other_name].filter(Boolean).join(" → ");
    const assist = event.assist_name ? `${words.assists} · ${event.assist_name}` : "";
    eventList.append(developmentElement("li", [`${event.minute}′ ${words[event.kind]}`, players, assist]
      .filter(Boolean).join(" · ")));
  }
  if (eventList.childElementCount) {
    const events = developmentElement("details");
    events.append(developmentElement("summary", words.events), eventList);
    developmentContent.append(events);
  }
  if (data.home_stats && data.away_stats) {
    const share = data.possession_home_pct;
    const totals = ["shots", "on_target", "saves", "corners", "fouls"].map((key) => [
      words[key], `${data.home_stats[key]} — ${data.away_stats[key]}`,
    ]);
    const stats = developmentElement("details");
    stats.append(developmentElement("summary", words.stats), reportDetails([
      [words.possession, `${percent(share)} — ${percent(100 - share)}`], ...totals,
    ]));
    developmentContent.append(stats);
  }
  const home = data.owned_club_id === data.home_club_id;
  const own = home ? data.home_lineup : data.away_lineup;
  const other = home ? data.away_lineup : data.home_lineup;
  for (const [name, players] of [[words.ownProgress, own], [words.opponent, other]]) {
    developmentContent.append(developmentElement("h2", name));
    for (const player of players) {
      developmentContent.append(reportLink(player.name, matchPlayerLine(player), {
        view: "match-player", arg: data.fixture_id, person: player.person_id,
      }));
    }
  }
}

function renderTrainingReport(data) {
  const words = developmentWords[locale];
  developmentContent.append(developmentElement("p", [
    data.due_at ? trainingTime(data.due_at, data.zone) : developmentDate(data.week_start, true),
    trainingCaption(data),
  ].join(" · "), "player-meta"));
  if (data.status === "cancelled" || !data.results.length) {
    const reason = data.results[0]?.reason;
    developmentContent.append(developmentElement("p", data.status === "cancelled"
      ? trainingWords[locale].reasons[reason] ?? words.cancelled : navMessages[locale].empty));
    return;
  }
  for (const player of data.results) {
    const title = [player.name, player.position].filter(Boolean).join(" · ");
    developmentContent.append(developmentElement("h2", title), reportDetails(trainingProgress(player)));
  }
}

function renderMatchPlayer(data) {
  const words = developmentWords[locale];
  const language = languages[locale];
  const {player} = data;
  const header = developmentElement("div", null, "player-header");
  const portrait = developmentElement("span");
  setPortrait(portrait, data.portrait_png);
  header.append(portrait, developmentElement("p", [
    data.club, `${language.age} ${player.age}`, developmentDate(data.date), matchPlayerLine(player),
  ].join(" · ")));
  const rows = [];
  if (data.is_own && player.form != null) rows.push([words.kickoffForm, `${player.form}/10`]);
  if (data.is_own && player.energy_bps != null) {
    rows.push([language.energy, percent(player.energy_bps / 100, 2)]);
  }
  if (player.goals) rows.push([words.goals, player.goals]);
  if (player.assists) rows.push([words.assists, player.assists]);
  if (player.saves) rows.push([words.saves, player.saves]);
  if (player.player_of_match) rows.push([words.best, ""]);
  if (player.injured) rows.push([language.injured, ""]);
  developmentContent.append(header);
  if (rows.length) developmentContent.append(reportDetails(rows));
  if (data.is_own) {
    const progress = matchProgress(player);
    if (progress.length) developmentContent.append(
      developmentElement("h2", words.ownProgress), reportDetails(progress),
    );
    developmentContent.append(asLink(words.matches, () => openDevelopment({
      view: "player-history", arg: player.person_id,
    })));
  }
}

function loadDevelopment(target) {
  const {view, arg, page, person} = target;
  const query = new URLSearchParams();
  if (arg) query.set("id", arg);
  if (page) query.set("page", view === "training-history" ? page - 1 : page);
  if (person) query.set("q", person);
  const words = developmentWords[locale];
  const titles = {
    history: sectionTitle("history", locale), "training-history": words.trainingHistory,
    "player-history": words.matches, report: words.report, "training-report": words.trainingReport,
    "match-player": words.matchPlayer,
  };
  const frame = (title) => {
    document.querySelector("#development-title").textContent = title;
    developmentContent.replaceChildren();
    developmentPages.replaceChildren();
    showPanel(developmentPanel);
    setRoute(view, arg, {page, person});
  };
  return request(`/api/v1/game/${view}?${query}`, (data) => {
    switch (view) {
      case "report":
        frame(matchScore(data));
        renderMatchReport(data);
        break;
      case "training-report":
        frame(titles[view]);
        renderTrainingReport(data);
        break;
      case "match-player":
        frame(data.name);
        renderMatchPlayer(data);
        break;
      default:
        frame(data.person_name ? `${titles[view]} · ${data.person_name}` : titles[view]);
        renderReports(target, data);
    }
  }, undefined, () => {
    frame(titles[view]);
    developmentContent.append(developmentElement("p", words.reportUnavailable));
  });
}

function renderPlayerActions(player) {
  const words = developmentWords[locale];
  const id = currentPlayer;
  const actions = document.querySelector("#player-actions");
  const contract = document.querySelector("#contract-action");
  actions.replaceChildren(asLink(words.matches, () => openDevelopment({view: "player-history", arg: id})));
  contract.replaceChildren();
  contract.hidden = true;
  if (player.status === "retired") return;
  actions.append(asLink(words.lineup, () => openDevelopment({view: "lineup"})));
  if (!ownerId || player.status !== "active") return;
  const note = developmentElement("p", null, "player-meta");
  note.setAttribute("role", "status");
  const display = (...contents) => {
    note.textContent = "";
    contract.replaceChildren(...contents, note);
    contract.hidden = false;
  };
  const cancel = () => asLink(words.cancel, () => { contract.hidden = true; });
  if (player.sale_minimum != null) {
    actions.append(asLink(words.sellOpen, () => {
      const amount = moneyInput("");
      const label = developmentElement("label", words.price);
      label.append(amount);
      const minimum = `${words.minimum} · ${new Intl.NumberFormat(locale).format(player.sale_minimum)}`;
      display(label, developmentElement("p", minimum, "player-meta"), asLink(words.sell, () => {
        const price = marketAmount(amount.value, player.sale_minimum, player.sale_maximum);
        if (!price) {
          note.textContent = marketWords[locale].invalid;
          return;
        }
        sendCommand("market.list", {person_id: id, price}, ownerId,
          () => display(developmentElement("p", words.listed)),
          () => { note.textContent = words.sellUnavailable; });
      }), cancel());
      amount.focus();
    }));
  }
  actions.append(asLink(words.releaseOpen, () => {
    display();
    sendCommand("player.release.quote", {person_id: id}, ownerId, (quote) => {
      const amount = new Intl.NumberFormat(locale).format(quote.compensation);
      display(developmentElement("p", `${words.compensation} · ${amount}`),
        asLink(words.release, () => sendCommand("player.release.confirm", {release_id: quote.id}, ownerId,
          () => {
            actions.replaceChildren();
            display(developmentElement("p", words.released),
              asLink(sectionTitle("finances", locale), () => openDevelopment({view: "finances"})),
              asLink(languages[locale].squadBack, goBack));
          }, () => { note.textContent = words.releaseUnavailable; })),
        cancel());
    }, () => { note.textContent = words.releaseUnavailable; });
  }));
}
