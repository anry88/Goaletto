const trainingPanel = document.querySelector("#training-panel");
const trainingContent = document.querySelector("#training-content");

const trainingWords = {
  ru: {
    back: "← Назад", open: "Открыть план", free: "Свободно", planned: "Есть тренировка",
    rest: "На этот день можно оставить отдых.", unavailable: "На эту дату тренировка недоступна.",
    focus: "Фокус", coach: "Тренер", basic: "Базовая подготовка", requires: "Нужен специалист",
    intensity: "Интенсивность", executor: "Исполнитель стандартов", pick: "Выберите игрока",
    price: "Стоимость", freeOfCharge: "Бесплатно", time: "Время занятия",
    trainingTime: "Время клуба", timeZone: "Часовой пояс", saveTime: "Сохранить время",
    timeHint: "Это предпочтение для будущих матчей и тренировок. Сохранённое расписание остаётся в силе.",
    change: "Изменить тренировку", review: "Проверить план", save: "Запланировать тренировку",
    saved: "Тренировка сохранена.", cancel: "Отменить тренировку", confirmCancel: "Да, отменить",
    cancelPrompt: "Отменить эту тренировку?", discard: "Назад к плану",
    changed: "Штаб изменился. Выбери занятие заново, чтобы закрепить нового тренера.",
    awaiting: "Тренировка ожидает выполнения.",
    rejected: "План больше недоступен. Обнови экран, чтобы проверить дату, штаб и расписание.",
    timeRejected: "Проверь время и название часового пояса, например Europe/Belgrade.",
    focusNames: {team: "Общая подготовка", physical: "Физическая подготовка"},
    roles: {head_coach: "Главный тренер", goalkeeping_coach: "Тренер вратарей",
      defence_coach: "Тренер защиты", midfield_coach: "Тренер полузащиты",
      wing_coach: "Тренер флангов", attack_coach: "Тренер атаки", fitness_coach: "Фитнес-тренер"},
    load: {low: "Щадящая нагрузка", medium: "Стандартная нагрузка",
      high: "Повышенная нагрузка и риск травмы"},
    reasons: {match: "У клуба матч", conditional: "Возможен матч",
      time_passed: "Время тренировки уже прошло", calendar_pending: "Календарь ещё готовится",
      manager_cancelled: "Тренировка отменена менеджером.", staff_changed: "Штаб изменился.",
      match_day: "Тренировка отменена из-за матча.", ownership_changed: "Владение клубом изменилось.",
      reselected: "Этот план заменён.", policy_updated: "Этот план отменён после обновления правил."},
  },
  en: {
    back: "← Back", open: "Open plan", free: "Free", planned: "Session planned",
    rest: "You can leave this day for rest.", unavailable: "Training is unavailable on this date.",
    focus: "Focus", coach: "Coach", basic: "Basic preparation", requires: "Specialist required",
    intensity: "Intensity", executor: "Set-piece taker", pick: "Select a player",
    price: "Cost", freeOfCharge: "Free", time: "Session time",
    trainingTime: "Club time", timeZone: "Time zone", saveTime: "Save time",
    timeHint: "Applies to future match and training scheduling. Existing bookings keep their times.",
    change: "Change training", review: "Review plan", save: "Schedule training",
    saved: "Training saved.", cancel: "Cancel training", confirmCancel: "Yes, cancel",
    cancelPrompt: "Cancel this training session?", discard: "Back to plan",
    changed: "Staff changed. Choose the session again to confirm the new coach.",
    awaiting: "Waiting for the session to be processed.",
    rejected: "This plan is unavailable. Refresh to check the date, staff and calendar.",
    timeRejected: "Check the time and time zone name, for example Europe/Belgrade.",
    focusNames: {team: "Team training", physical: "Fitness training"},
    roles: {head_coach: "Head coach", goalkeeping_coach: "Goalkeeper coach",
      defence_coach: "Defensive coach", midfield_coach: "Midfield coach",
      wing_coach: "Wing coach", attack_coach: "Attacking coach", fitness_coach: "Fitness coach"},
    load: {low: "Light workload", medium: "Standard workload",
      high: "Higher workload and injury risk"},
    reasons: {match: "Match scheduled", conditional: "Possible match",
      time_passed: "The training time has passed", calendar_pending: "Calendar is being prepared",
      manager_cancelled: "Training cancelled by the manager.", staff_changed: "Staff changed.",
      match_day: "Training cancelled due to a match.", ownership_changed: "Club ownership changed.",
      reselected: "This plan was replaced.", policy_updated: "This plan was cancelled after a rules update."},
  },
};

function trainingTime(iso, zone) {
  return new Date(iso).toLocaleString(locale, {
    dateStyle: "medium", timeStyle: "short", timeZone: zone ?? "UTC",
  });
}

function trainingFocus(focus) {
  return trainingWords[locale].focusNames[focus] ?? languages[locale].skillNames[focus] ?? focus;
}

function trainingDateState(item) {
  const l = trainingWords[locale];
  if (!item?.reason) return item?.selected ? l.planned : l.free;
  return [l.reasons[item.reason], languages[locale].competitions[item.competition], item.opponent]
    .filter(Boolean).join(" · ");
}

function trainingField(label, input) {
  if (input instanceof HTMLSelectElement) return pickerField(label, input, "training-field");
  const field = developmentElement("label", label, "training-field");
  input.setAttribute("aria-label", label);
  field.append(input);
  return field;
}

async function trainingCommand(data, kind, params, note, rejected) {
  let accepted = false;
  await sendCommand(kind, params, data.ownership_id, () => { accepted = true; }, rejected);
  if (accepted) await loadTraining(data.week_start.slice(0, 10), note);
}

function trainingClock(data) {
  const l = trainingWords[locale];
  const details = developmentElement("details", null, "training-clock");
  details.append(developmentElement("summary", l.trainingTime),
    developmentElement("p", l.timeHint, "player-meta"));
  let minute = data.preferred_kickoff_minute;
  if (minute == null) {
    const localTime = new Intl.DateTimeFormat("en-GB", {
      timeZone: data.zone, hour: "2-digit", minute: "2-digit", hourCycle: "h23",
    }).format(new Date(data.selection_due_at));
    const [hours, minutes] = localTime.split(":").map(Number);
    minute = hours * 60 + minutes;
  }
  const clock = halfHourOptions(minute);
  const zone = document.createElement("input");
  zone.type = "text";
  zone.value = data.zone;
  zone.required = true;
  zone.maxLength = 80;
  const notice = developmentElement("p", "", "player-meta");
  notice.setAttribute("role", "status");
  details.append(trainingField(l.time, clock), trainingField(l.timeZone, zone), asLink(l.saveTime, () => {
    if (!zone.reportValidity()) return;
    const params = {};
    if (zone.value.trim() !== data.zone) params.zone = zone.value.trim();
    if (Number(clock.value) !== minute) params.minute = Number(clock.value);
    if (Object.keys(params).length) trainingCommand(data, "settings.kickoff", params,
      "", () => { notice.textContent = l.timeRejected; });
  }), notice);
  return details;
}

function trainingForm(data, actions, message) {
  const l = trainingWords[locale];
  const form = developmentElement("div", null, "training-form");
  const focus = document.createElement("select");
  for (const item of data.focus_options) {
    const title = trainingFocus(item.focus);
    const role = l.roles[item.role] ?? item.role;
    const option = new Option(item.available ? title : `${title} · ${role}`, item.focus);
    option.disabled = !item.available;
    focus.append(option);
  }
  focus.value = data.available.includes(data.plan?.focus) ? data.plan.focus : "team";
  const intensity = document.createElement("select");
  for (const key of data.intensities) {
    intensity.append(new Option(developmentWords[locale][key], key));
  }
  intensity.value = data.plan?.intensity ?? "medium";
  const executor = document.createElement("select");
  executor.append(new Option(l.pick, ""));
  const eligible = new Set(data.eligible_executors);
  for (const member of data.members.filter((p) => eligible.has(p.id))) {
    executor.append(new Option(`${member.name} · ${member.position}`, member.id));
  }
  executor.value = eligible.has(data.plan?.executor_id) ? data.plan.executor_id : "";
  const executorField = trainingField(l.executor, executor);
  const coach = developmentElement("p", "", "player-meta");
  const workload = developmentElement("p", "", "player-meta");
  const review = asLink(l.review, () => {
    const choice = data.focus_options.find((item) => item.focus === focus.value);
    if (!choice?.available || (focus.value === "set_pieces" && !executor.value)) return;
    const params = {week: data.week_start, focus: focus.value, intensity: intensity.value};
    if (focus.value === "set_pieces") params.executor_id = executor.value;
    const rows = [
      [l.focus, trainingFocus(params.focus)], [l.time, trainingTime(data.selection_due_at, data.zone)],
      [l.coach, choice.coach ?? l.basic], [l.intensity, l.load[params.intensity]],
      [l.price, l.freeOfCharge],
    ];
    if (params.executor_id) rows.push([l.executor, executor.selectedOptions[0].textContent]);
    const save = asLink(data.plan?.status === "scheduled" ? l.change : l.save, () => {
      trainingCommand(data, "training.select", params, l.saved,
        () => { message.textContent = l.rejected; });
    });
    save.className = "action";
    form.hidden = true;
    actions.replaceChildren(reportDetails(rows), save, asLink(l.discard, () => {
      actions.replaceChildren();
      form.hidden = false;
    }));
  });
  const refresh = () => {
    const choice = data.focus_options.find((item) => item.focus === focus.value);
    const needsExecutor = focus.value === "set_pieces";
    executorField.hidden = !needsExecutor;
    coach.textContent = `${l.coach} · ${choice?.coach ?? l.basic}`;
    workload.textContent = l.load[intensity.value];
    review.disabled = needsExecutor && !executor.value;
  };
  for (const input of [focus, intensity, executor]) input.addEventListener("change", refresh);
  refresh();
  form.append(trainingField(l.focus, focus), coach, trainingField(l.intensity, intensity),
    workload, executorField, review);
  return form;
}

function renderTraining(data, note) {
  const l = trainingWords[locale];
  const words = languages[locale];
  document.querySelector("#training-title").textContent = sectionTitle("training", locale);
  document.querySelector("#training-back").textContent = l.back;
  const day = data.week_start.slice(0, 10);
  const tabs = developmentElement("div", null, "training-days");
  const dates = new Intl.DateTimeFormat(locale, {day: "numeric", month: "short", timeZone: "UTC"});
  for (const item of data.dates) {
    const selected = item.day.slice(0, 10) === day;
    const label = dates.format(new Date(item.day));
    const button = asLink(label, () => loadTraining(item.day.slice(0, 10)));
    if (selected) button.setAttribute("aria-current", "date");
    button.setAttribute("aria-label", `${label} · ${trainingDateState(item)}`);
    button.append(developmentElement("small", item.reason ? "•" : item.selected ? "✓" : ""));
    tabs.append(button);
  }
  const message = developmentElement("p", note, "player-meta");
  message.setAttribute("role", "status");
  const summary = developmentElement("div", null, "training-summary");
  const plan = data.plan;
  if (data.blocked) summary.append(developmentElement("p", trainingDateState(data.block_reason) || l.unavailable));
  if (plan) {
    const status = plan.status === "scheduled" ? (data.can_cancel ? l.planned : l.awaiting)
      : words.statuses[plan.status];
    const facts = [
      status, trainingCaption(plan), trainingTime(plan.due_at, data.zone),
      data.pinned_coach,
    ].filter(Boolean).join(" · ");
    summary.append(developmentElement("p", facts));
    if (plan.status === "cancelled" && l.reasons[plan.reason]) {
      summary.append(developmentElement("p", l.reasons[plan.reason], "player-meta"));
    }
    if (["applied", "cancelled"].includes(plan.status)) {
      summary.append(asLink(developmentWords[locale].report,
        () => openDevelopment({view: "training-report", arg: plan.id})));
    }
  } else if (data.can_select) {
    summary.append(developmentElement("p", `${l.time} · ${trainingTime(data.selection_due_at, data.zone)}`),
      developmentElement("p", l.rest, "player-meta"));
  }
  if (data.staff_changed) summary.append(developmentElement("p", l.changed));
  const confirmation = developmentElement("div", null, "training-confirmation");
  if (data.can_cancel) {
    summary.append(asLink(l.cancel, () => {
      if (form) form.hidden = true;
      confirmation.replaceChildren(developmentElement("p", l.cancelPrompt), asLink(l.confirmCancel, () => {
        trainingCommand(data, "training.cancel", {plan_id: plan.id}, "",
          () => { message.textContent = l.rejected; });
      }), asLink(l.discard, () => {
        confirmation.replaceChildren();
        if (form) form.hidden = false;
      }));
    }));
  }
  const form = data.can_select ? trainingForm(data, confirmation, message) : null;
  trainingContent.replaceChildren(tabs, summary, message, ...(form ? [form] : []), confirmation,
    trainingClock(data),
    asLink(developmentWords[locale].trainingHistory, () => openDevelopment({view: "training-history"})));
  showPanel(trainingPanel);
  setRoute("training", day);
}

function loadTraining(day, note = "") {
  const path = "/api/v1/game/training" + (day ? `?day=${encodeURIComponent(day)}` : "");
  return request(path, (data) => renderTraining(data, note), undefined, () => {
    if (day) {
      setTimeout(() => loadTraining(undefined, trainingWords[locale].unavailable), 0);
      return;
    }
    renderOverview("training", {}, true);
  });
}
