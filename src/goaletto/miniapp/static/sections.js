const sectionTitles = {
  lineup: ["Расстановка", "Lineup"],
  training: ["Тренировки", "Training"],
  market: ["Трансферы", "Transfers"],
  "free-agents": ["Свободные агенты", "Free agents"],
  staff: ["Штаб", "Staff"],
  "staff-market": ["Рынок штаба", "Staff market"],
  scout: ["Скаут", "Scouting"],
  academy: ["Академия", "Academy"],
  stadium: ["Стадион", "Stadium"],
  finances: ["Финансы", "Finances"],
  friendly: ["Товарищеские", "Friendlies"],
  standings: ["Таблица лиги", "Standings"],
  history: ["Результаты", "Results"],
  seasons: ["Сезоны", "Seasons"],
  settings: ["Настройки", "Settings"],
  country: ["Страна клуба", "Club country"],
  rename: ["Название клуба", "Club name"],
  stars: ["Покупки Stars", "Stars purchases"],
  help: ["Помощь", "Help"],
  feedback: ["Оставить отзыв", "Leave feedback"],
};

const mainSections = [
  "lineup", "training", "standings", "history", "market", "free-agents", "staff", "scout",
  "academy", "stadium", "finances", "friendly", "settings", "help",
];

const navMessages = {
  ru: {
    sections: "Разделы клуба", retry: "Повторить", empty: "Здесь пока ничего нет.",
    offline: "Нет сети. Повторите, когда соединение вернётся.",
    error: "Не удалось обновить этот экран. Нажмите «Обновить».",
    writeError: "Не удалось получить ответ. Повторите действие.",
    preparing: "Клубы готовятся. Здесь появится список, когда они будут готовы.",
    help: "Откройте «Состав» для карточек игроков и «Календарь» для матчей и тренировок. Если клуб ещё не получен, начните с выбора клуба.",
    feedbackIntro: "Что можно улучшить? Отзыв добровольный.",
    feedbackNext: "Ответ записан. Можно добавить комментарий.",
    feedbackDone: "Спасибо. Отзыв сохранён.",
    feedbackComment: "Комментарий", send: "Отправить", skip: "Пропустить",
    feedbackOptOut: "Отключить приглашения оставить отзыв",
    feedbackOptedOut: "Приглашения оставить отзыв отключены.",
    feedbackUnavailable: "Сейчас отзыв недоступен.",
    reasons: ["Непонятно, что делать дальше", "Сложно настроить состав", "Долго ждать", "Неудобное время", "Неинтересно", "Техническая проблема", "Другое"],
    formation: "Схема", captain: "Капитан", players: "Игроки", available: "Доступно", capacity: "Вместимость",
    supporters: "Болельщики", balance: "Баланс", reserved: "В резерве", wages: "Зарплаты", income: "Спонсор",
    level: "Уровень", position: "Место", points: "Очки", timeZone: "Часовой пояс",
    nextPlan: "Тренировка", expanding: "Расширение", scout: "Скаут", name: "Название",
    language: "Язык", reminders: "Напоминания", yes: "Включены", no: "Выключены",
    season: "Сезон", noPlan: "Не запланирована", noScout: "Не нанят", noCountry: "Не выбрана",
    fee: "Цена", cycleWage: "Зарплата за 4 дня", upgrade: "Следующее улучшение",
    expansionPrice: "Расширение до", searchDays: (days) => `Поиск · ${days} дн.`,
  },
  en: {
    sections: "Club sections", retry: "Retry", empty: "Nothing here yet.",
    offline: "You are offline. Try again when the connection returns.",
    error: "Couldn't update this screen. Tap Refresh to retry.",
    writeError: "Couldn't get a response. Try the action again.",
    preparing: "Clubs are being prepared. The list will appear when they are ready.",
    help: "Open Squad for player cards and Calendar for matches and training. If you have no club, start by choosing one.",
    feedbackIntro: "What could we improve? Feedback is optional.",
    feedbackNext: "Response saved. You can add a comment.",
    feedbackDone: "Thanks. Your feedback was saved.",
    feedbackComment: "Comment", send: "Send", skip: "Skip",
    feedbackOptOut: "Turn off feedback invitations",
    feedbackOptedOut: "Feedback invitations are off.",
    feedbackUnavailable: "Feedback is unavailable right now.",
    reasons: ["Unclear what to do next", "Hard to set the lineup", "Long wait", "Unsuitable time", "Uninteresting game", "Technical problem", "Other"],
    formation: "Formation", captain: "Captain", players: "Players", available: "Available", capacity: "Capacity",
    supporters: "Supporters", balance: "Balance", reserved: "Reserved", wages: "Wages", income: "Sponsor",
    level: "Level", position: "Position", points: "Points", timeZone: "Time zone",
    nextPlan: "Training", expanding: "Expansion", scout: "Scout", name: "Name",
    language: "Language", reminders: "Reminders", yes: "On", no: "Off",
    season: "Season", noPlan: "None scheduled", noScout: "None hired", noCountry: "Not selected",
    fee: "Fee", cycleWage: "Four-day wage", upgrade: "Next upgrade",
    expansionPrice: "Expansion to", searchDays: (days) => `Search · ${days} days`,
  },
};

const feedbackReasons = [
  "unclear_next_step", "difficult_lineup", "long_wait", "inconvenient_time",
  "uninteresting_game", "technical_problem", "other",
];

const relatedSections = {
  staff: ["staff-market", "scout"], market: ["free-agents"], history: ["standings", "seasons"],
  seasons: ["standings"], settings: ["country", "rename", "stars", "feedback"],
  help: ["feedback"],
};

function sectionTitle(key, locale) {
  return sectionTitles[key][locale === "en" ? 1 : 0];
}

function overviewRows(key, d, locale) {
  const l = navMessages[locale];
  const n = new Intl.NumberFormat(locale);
  const money = (value) => value == null ? "—" : n.format(BigInt(value));
  const terms = (fee, wage) => `${l.fee} ${money(fee)} · ${l.cycleWage} ${money(wage)}`;
  switch (key) {
    case "market":
      return (d.items ?? []).map((item) => [item.player.name, money(item.price ?? item.auction.initial_price)]);
    case "staff":
      return (d.employed ?? []).map((item) => [item[1], item[3]]);
    case "staff-market":
    case "free-agents":
      return (d.items ?? []).map((item) => [item.person.name, terms(item.offer.fee, item.offer.weekly_rate)]);
    case "scout":
      return [
        [l.scout, d.scout?.name ?? l.noScout],
        ...Object.entries(d.search_fees ?? {}).map(([days, fee]) => [l.searchDays(days), money(fee)]),
        ...(d.findings ?? []).map((item) => [item.person.name, terms(item.terms.fee, item.terms.cycle_rate)]),
      ];
    case "academy":
      return [[l.level, d.level], [l.upgrade, d.next_upgrade_cost == null ? null : money(d.next_upgrade_cost)],
        ...(d.candidates ?? []).map((item) => [item.name, item.position])];
    case "stadium":
      return [
        [l.capacity, money(d.capacity)], [l.supporters, money(d.supporters)],
        [l.expanding, d.expansion ? money(d.expansion.to_capacity) : null],
        [d.next_expansion ? `${l.expansionPrice} ${money(d.next_expansion.capacity)}` : l.upgrade,
          d.next_expansion ? money(d.next_expansion.cost) : null],
      ];
    case "friendly":
      return [...(d.incoming ?? []), ...(d.outgoing ?? []), ...(d.recent ?? [])]
        .map((item) => [`${item.home_name} — ${item.away_name}`, item.day]);
    case "standings":
      return (d.table ?? []).map((item, index) => [`${index + 1}. ${item.name ?? item.club_name}`, item.points]);
    case "seasons":
      return (d.entries ?? []).map((item) => [`${l.season} ${item.number}`, d.tier ?? item.tier]);
    case "settings":
      return [[l.language, d.locale === "en" ? "English" : "Русский"], [l.timeZone, d.timezone_name], [l.reminders, d.reminders_enabled ? l.yes : l.no]];
    case "country":
      return [[sectionTitle("country", locale), d.country_code ?? l.noCountry]];
    case "rename":
      return [[l.name, d.name]];
    case "stars":
      return (d.payments ?? []).map((item) => [item.product === "vip" ? "VIP" : sectionTitle("rename", locale), `${item.amount} Stars`]);
    default:
      return [];
  }
}
