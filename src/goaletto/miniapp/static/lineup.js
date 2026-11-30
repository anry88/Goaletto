const lineupPanel = document.querySelector("#lineup-panel");
const lineupContent = document.querySelector("#lineup-content");
const lineupNotice = document.querySelector("#lineup-notice");
const lineupPicker = document.querySelector("#lineup-picker");
let lineupEditor = null;

const lineupWords = {
  ru: {
    back: "← Назад", close: "Закрыть", formation: "Схема", captain: "Капитан",
    tactic: "Тактика", mentality: "Настрой", save: "Сохранить состав", saved: "Состав сохранён.",
    changed: "Состав уже изменён в боте или другом окне. Загрузите сохранённую версию и внесите свои правки заново.",
    ownerChanged: "Владение клубом изменилось. Вернитесь на главный экран.",
    reload: "Загрузить сохранённый состав", until: "Сохранить до", locked: "Состав на матч зафиксирован.",
    awaiting: "Срок сохранения прошёл. Матч ещё ожидает запуска.",
    availability: "Дисциплина", ban: "Дисквалификация", injured: "Травма", fitByKickoff: "Восстановится к матчу",
    pick: "Выберите игрока", vacancy: "Свободное место", add: "Добавить в запас",
    remove: "Убрать из заявки", offPosition: "Непривычная позиция", exp: "Опыт",
    automatic: "Автоматический состав на матч", adopt: "Использовать этот состав",
    coverage: "Для автоматической замены не хватает доступных игроков. Проверьте стартовый состав.",
    instructions: "Индивидуальные указания в матче", limit: "Лимит указаний тренера",
    empty: "Нет доступных игроков.",
    rejections: {
      count: "Выберите 11 игроков в основу.",
      duplicate: "Каждого игрока можно включить в заявку один раз.",
      goalkeeper: "Проверьте вратаря и его место на поле.",
      goalkeeper_assignment: "Проверьте вратаря и его место на поле.",
      injured: "Замените травмированного игрока в основе.",
      suspended: "Уберите дисквалифицированного игрока из заявки на этот турнир.",
      foreign: "Состав клуба изменился. Обновите список игроков.",
      retired: "Игрок завершил карьеру. Выберите другого.",
      captain: "Выберите капитана из стартового состава.",
      tactic: "Выберите тактику, которую знает тренер.",
      shape: "Проверьте расположение игроков по выбранной схеме.",
      formation: "Выберите доступную схему.",
      mentality: "Выберите доступный настрой.",
    },
    tactics: {normal: "Обычная", defence: "Оборона", pressing: "Прессинг", counter: "Контратаки",
      wings: "Игра по флангам", long_balls: "Длинные мячи"},
    mentalities: {ultra_attack: "Ультраатака", attack: "Атака", balanced: "Сбалансированный",
      defence: "Защита", ultra_defence: "Ультразащита"},
    moves: {long_shots: "Бить издали", move_left: "Смещаться налево",
      move_right: "Смещаться направо", drop_back: "Отходить назад", runs_behind: "Забегать за спины"},
  },
  en: {
    back: "← Back", close: "Close", formation: "Formation", captain: "Captain",
    tactic: "Tactics", mentality: "Mentality", save: "Save lineup", saved: "Lineup saved.",
    changed: "The lineup changed in the bot or another window. Load the saved version and make your edits again.",
    ownerChanged: "Club ownership changed. Return to the home screen.",
    reload: "Load saved lineup", until: "Save by", locked: "The lineup for this match is locked.",
    awaiting: "The lineup deadline passed. The match is waiting to start.",
    availability: "Discipline", ban: "Suspended", injured: "Injured", fitByKickoff: "Fit by kickoff",
    pick: "Select a player", vacancy: "Empty slot", add: "Add to bench", remove: "Remove from squad",
    offPosition: "Unfamiliar position", exp: "XP",
    automatic: "Automatic lineup for the match", adopt: "Use this lineup",
    coverage: "There are too few eligible players for automatic replacements. Review your starters.",
    instructions: "Individual instructions during the match", limit: "Coach instruction limit",
    empty: "No eligible players.",
    rejections: {
      count: "Select eleven starters.", duplicate: "Select each player once.",
      goalkeeper: "Check the goalkeeper and their slot.",
      goalkeeper_assignment: "Check the goalkeeper and their slot.",
      injured: "Replace the injured starter.", suspended: "Remove the suspended player for this competition.",
      foreign: "The club squad changed. Refresh the player list.", retired: "This player retired. Select another.",
      captain: "Select a captain from the starters.", tactic: "Choose a tactic the coach knows.",
      shape: "Check the player positions for this formation.", formation: "Choose an available formation.",
      mentality: "Choose an available mentality.",
    },
    tactics: {normal: "Normal", defence: "Defence", pressing: "Pressing", counter: "Counterattack",
      wings: "Wing play", long_balls: "Long balls"},
    mentalities: {ultra_attack: "Ultra attacking", attack: "Attacking", balanced: "Balanced",
      defence: "Defensive", ultra_defence: "Ultra defensive"},
    moves: {long_shots: "Shoot from distance", move_left: "Move left", move_right: "Move right",
      drop_back: "Drop back", runs_behind: "Run in behind"},
  },
};

function lineupDraft(data, saved = data.saved_template) {
  const template = saved ?? {
    starters: data.starters, bench: data.bench.map((p) => p.person_id), captain_id: data.captain_id,
  };
  const players = new Map([...data.starters, ...data.bench, ...data.reserves].map((p) => [p.person_id, p]));
  const starters = template.starters.map(({person_id, slot_position}) => ({
    person_id: players.has(person_id) ? person_id : null, slot_position,
  }));
  const roles = data.formations[data.formation];
  return {
    formation: data.formation, tactic: data.tactic, mentality: data.mentality,
    starters: starters.length === roles.length ? starters : formationPicks(roles, starters, players),
    bench: template.bench.filter((id) => players.has(id)),
    captain_id: template.captain_id,
  };
}

function formationPicks(roles, previous, players) {
  const previousKeeper = previous.find((pick) => pick.slot_position === "GK")?.person_id;
  const members = previous.map((pick) => players.get(pick.person_id)).filter(Boolean);
  const keeper = members.find((p) => p.position === "GK") ?? players.get(previousKeeper);
  const available = members.filter((p) => p !== keeper && p.position !== "GK");
  return roles.map((role) => {
    let id = keeper?.person_id ?? null;
    if (role !== "GK") {
      const member = available.find((p) => p.position === role)
        ?? available.find((p) => p.alternatives.includes(role)) ?? available[0];
      id = member?.person_id ?? null;
      if (member) available.splice(available.indexOf(member), 1);
    }
    return {person_id: id, slot_position: role};
  });
}

function captainFor(draft) {
  if (!draft.starters.some((pick) => pick.person_id && pick.person_id === draft.captain_id)) {
    draft.captain_id = draft.starters.find((pick) => pick.person_id)?.person_id ?? null;
  }
}

function lineupDirty() {
  return JSON.stringify(lineupEditor.draft) !== lineupEditor.base;
}

function lineupCanEdit() {
  return !lineupEditor.data.locked && !lineupEditor.conflict;
}

function injuredForLineup(player) {
  return player.injured_at_kickoff ?? player.injured;
}

function canStart(player, role, emergency) {
  if (!player || player.suspended || injuredForLineup(player)) return false;
  return role === "GK" ? player.position === "GK" || emergency : player.position !== "GK";
}

function lineupProblem(draft, data, players) {
  if (draft.starters.some((pick) => !players.has(pick.person_id))) return "count";
  const selected = [...draft.starters.map((p) => p.person_id), ...draft.bench];
  if (selected.some((id) => !players.has(id))) return "foreign";
  if (new Set(selected).size !== selected.length) return "duplicate";
  if (selected.some((id) => players.get(id).suspended)) return "suspended";
  if (draft.starters.some((pick) => injuredForLineup(players.get(pick.person_id)))) return "injured";
  if (draft.starters.some((pick) => !canStart(players.get(pick.person_id), pick.slot_position, data.emergency_goalkeeper))) {
    return "goalkeeper";
  }
  if (!data.allowed_tactics.includes(draft.tactic)) return "tactic";
  return null;
}

function changeLineup(update) {
  if (busy || !lineupCanEdit()) return;
  update(lineupEditor.draft);
  captainFor(lineupEditor.draft);
  lineupEditor.note = "";
  renderLineup();
}

function lineupSelect(label, values, current, action) {
  const field = developmentElement("label", label, "lineup-field");
  const select = document.createElement("select");
  select.setAttribute("aria-label", label);
  const options = new Map(values);
  for (const [value, name] of options) select.append(new Option(name, value));
  if (current != null && !options.has(current)) select.append(new Option(current, current, false, true));
  select.value = current ?? "";
  select.addEventListener("change", () => action(select.value));
  field.append(select);
  return field;
}

function lineupCondition(player, role) {
  const l = lineupWords[locale];
  const words = languages[locale];
  const positions = [player.position, ...player.alternatives];
  const offRole = role && !positions.includes(role);
  const experience = role && new Map(player.position_experience).get(role);
  return [
    positions.join(" / "),
    `${words.form} ${player.form}/10`, `${words.energy} ${percent(player.energy_bps / 100)}`,
    role ? `${l.exp} ${percent((experience ?? 0) / 10000, 4)}` : "",
    offRole ? l.offPosition : "",
    player.injured ? (injuredForLineup(player) ? l.injured : l.fitByKickoff) : "",
    player.last_season ? words.lastSeason : "",
    player.suspended ? l.ban : player.tournament_yellows ? "🟨 1/2" : "",
  ].filter(Boolean).join(" · ");
}

function lineupPlayerRow(player, action, role = null) {
  const name = player.name;
  const row = action ? asLink(name, action) : developmentElement("div", name, "lineup-player-row");
  row.append(developmentElement("span", lineupCondition(player, role), "player-meta"));
  return row;
}

function lineupChoose(index, bench) {
  if (!lineupCanEdit()) return;
  const {data, draft, players} = lineupEditor;
  const l = lineupWords[locale];
  const slot = bench ? null : draft.starters[index];
  const role = slot?.slot_position;
  const outgoing = bench ? draft.bench[index] : slot.person_id;
  const started = new Map(draft.starters.map((pick, i) => [pick.person_id, i]));
  const choices = document.querySelector("#lineup-choices");
  document.querySelector("#lineup-picker-title").textContent = role ? `${l.pick} · ${role}` : l.pick;
  document.querySelector("#lineup-picker-close").textContent = l.close;
  choices.replaceChildren();

  const choose = (player) => {
    lineupPicker.close();
    changeLineup((d) => {
      if (bench) {
        d.bench[index] = player.person_id;
        return;
      }
      const oldIndex = started.get(player.person_id);
      if (oldIndex !== undefined) {
        d.starters[oldIndex].person_id = outgoing;
      } else if (d.bench.includes(player.person_id)) {
        const i = d.bench.indexOf(player.person_id);
        if (outgoing && !players.get(outgoing)?.suspended) d.bench[i] = outgoing;
        else d.bench.splice(i, 1);
      }
      d.starters[index].person_id = player.person_id;
      if (d.captain_id === outgoing && oldIndex === undefined) d.captain_id = player.person_id;
    });
  };

  for (const player of [...players.values()].sort((a, b) => a.name.localeCompare(b.name, locale))) {
    const id = player.person_id;
    if (id === outgoing || player.suspended || injuredForLineup(player)) continue;
    const from = started.get(id);
    const usable = bench
      ? from === undefined && !draft.bench.includes(id)
      : canStart(player, role, data.emergency_goalkeeper)
        && (from === undefined || !outgoing
          || canStart(players.get(outgoing), draft.starters[from].slot_position, data.emergency_goalkeeper));
    if (usable) choices.append(lineupPlayerRow(player, () => choose(player), role));
  }
  if (!choices.childElementCount) choices.append(developmentElement("p", l.empty));
  if (bench && outgoing) {
    choices.append(asLink(l.remove, () => {
      lineupPicker.close();
      changeLineup((d) => d.bench.splice(index, 1));
    }));
  }
  lineupPicker.showModal();
}

function lineupPitch(draft, players, groups) {
  const l = lineupWords[locale];
  const field = developmentElement("div", null, "lineup-pitch");
  for (const roles of groups) {
    const row = developmentElement("div", null, "lineup-pitch-row");
    draft.starters.forEach((pick, index) => {
      if (!roles.includes(pick.slot_position)) return;
      const player = players.get(pick.person_id);
      const tile = developmentElement("button", null, "lineup-slot");
      tile.type = "button";
      const slotLabel = pick.slot_position + (player && draft.captain_id === player.person_id ? " ©" : "");
      const display = player?.name.trim().split(/\s+/).at(-1) ?? l.vacancy;
      tile.append(developmentElement("span", slotLabel, "lineup-role"));
      tile.append(developmentElement("strong", display));
      if (player) {
        const status = player.suspended ? " ⛔" : injuredForLineup(player) ? " ✚" : "";
        tile.append(developmentElement("small", `${player.form}/10 · ${percent(player.energy_bps / 100, 0)}${status}`));
        if (!canStart(player, pick.slot_position, lineupEditor.data.emergency_goalkeeper)) {
          tile.classList.add("lineup-unavailable");
        }
      }
      const caption = [pick.slot_position, player?.name ?? l.vacancy, player && lineupCondition(player, pick.slot_position)];
      tile.setAttribute("aria-label", caption.filter(Boolean).join(" · "));
      tile.addEventListener("click", () => lineupChoose(index, false));
      row.append(tile);
    });
    field.append(row);
  }
  return field;
}

function lineupGroup(title, className, open = false) {
  const details = developmentElement("details", null, className);
  details.open = lineupContent.querySelector(`.${className}`)?.open ?? open;
  details.append(developmentElement("summary", title));
  return details;
}

function renderLineup() {
  const editor = lineupEditor;
  const {data, draft, players, conflict, note} = editor;
  const l = lineupWords[locale];
  const words = languages[locale];
  const deadline = data.lock_at ? new Date(data.lock_at).toLocaleString(locale, {
    dateStyle: "medium", timeStyle: "short", timeZone: data.timezone_name,
  }) : "";
  document.querySelector("#lineup-title").textContent = sectionTitle("lineup", locale);
  document.querySelector("#lineup-back").textContent = l.back;
  const problem = lineupProblem(draft, data, players);
  const lockMessage = data.awaiting_lineup_lock ? l.awaiting : l.locked;
  const status = conflict ? l.changed : data.locked ? lockMessage : l.rejections[problem];
  lineupNotice.textContent = note || status || "";
  lineupNotice.hidden = !lineupNotice.textContent;
  const context = developmentElement("p", [
    !data.locked && deadline ? `${l.until} ${deadline}` : "",
    data.discipline_competition ? `${l.availability} · ${words.competitions[data.discipline_competition]}` : "",
  ].filter(Boolean).join(" · "), "player-meta");
  context.hidden = !context.textContent;
  const controls = developmentElement("fieldset", null, "lineup-controls");
  controls.disabled = !lineupCanEdit();
  const settings = developmentElement("div", null, "lineup-settings");
  settings.append(
    lineupSelect(l.formation, Object.keys(data.formations).map((value) => [value, value]), draft.formation,
      (value) => changeLineup((d) => {
        d.formation = value;
        d.starters = formationPicks(data.formations[value], d.starters, players);
      })),
    lineupSelect(l.tactic, data.allowed_tactics.map((value) => [value, l.tactics[value]]), draft.tactic,
      (value) => changeLineup((d) => { d.tactic = value; })),
    lineupSelect(l.mentality, data.allowed_mentalities.map((value) => [value, l.mentalities[value]]), draft.mentality,
      (value) => changeLineup((d) => { d.mentality = value; })),
  );
  controls.append(settings, lineupPitch(draft, players, data.position_rows));
  const captains = draft.starters.map((pick) => players.get(pick.person_id)).filter(Boolean);
  controls.append(lineupSelect(l.captain, captains.map((p) => [p.person_id, p.name]), draft.captain_id,
    (value) => changeLineup((d) => { d.captain_id = value; })));

  const bench = lineupGroup(`${words.bench} · ${draft.bench.length}/${data.bench_limit}`, "lineup-bench", true);
  draft.bench.forEach((id, index) => {
    const player = players.get(id);
    if (player) bench.append(lineupPlayerRow(player, () => lineupChoose(index, true)));
    else bench.append(asLink(l.remove, () => changeLineup((d) => d.bench.splice(index, 1))));
  });
  const taken = new Set([...draft.starters.map((pick) => pick.person_id), ...draft.bench]);
  const reserves = [...players.values()].filter((p) => !taken.has(p.person_id));
  if (draft.bench.length < data.bench_limit && reserves.some((p) => !p.suspended && !injuredForLineup(p))) {
    bench.append(asLink(l.add, () => lineupChoose(draft.bench.length, true)));
  }
  controls.append(bench);
  if (reserves.length) {
    const outside = lineupGroup(`${words.outside} · ${reserves.length}`, "lineup-outside");
    reserves.forEach((player) => outside.append(lineupPlayerRow(player)));
    controls.append(outside);
  }

  const preview = [];
  if (data.preview_unavailable) {
    preview.push(developmentElement("p", l.coverage, "player-meta"));
  } else if (data.automatic_preview && !data.locked) {
    const group = lineupGroup(l.automatic, "lineup-preview");
    const list = developmentElement("ul");
    data.starters.forEach((p) => list.append(developmentElement("li", `${p.slot_position} · ${p.name}`)));
    group.append(list);
    controls.append(group);
    const use = asLink(l.adopt, () => changeLineup((d) => {
      const suggested = lineupDraft(data, null);
      d.formation = suggested.formation;
      d.starters = suggested.starters;
      d.bench = suggested.bench;
      d.captain_id = suggested.captain_id;
    }));
    group.append(use);
  }

  const save = developmentElement("button", l.save, "action lineup-save");
  save.type = "button";
  save.disabled = Boolean(problem) || !(lineupDirty() || !data.saved_template?.captain_id);
  save.addEventListener("click", saveLineup);
  if (lineupCanEdit()) controls.append(save);

  const instructions = lineupGroup(l.instructions, "lineup-instructions");
  instructions.append(developmentElement("p", `${l.limit} · ${data.instruction_limit}`));
  const instructionList = developmentElement("ul");
  data.live_instructions.forEach((key) => instructionList.append(developmentElement("li", l.moves[key] ?? key)));
  instructions.append(instructionList);
  if (conflict) {
    preview.unshift(editor.ownershipChanged
      ? asLink(words.clubBack, loadHome)
      : asLink(l.reload, () => loadLineup({replace: true})));
  }
  lineupContent.replaceChildren(context, ...preview, controls, instructions);
  showPanel(lineupPanel);
  setRoute("lineup");
}

function loadLineup({replace = false, note = ""} = {}) {
  return request("/api/v1/game/lineup", (data) => {
    if (lineupPicker.open) lineupPicker.close();
    const existing = lineupEditor;
    const keep = !replace && existing?.data.ownership_id === data.ownership_id && lineupDirty();
    const draft = keep ? existing.draft : lineupDraft(data);
    if (!keep) captainFor(draft);
    lineupEditor = {
      data, draft, note, conflict: Boolean(keep && existing.version !== data.version),
      version: keep ? existing.version : data.version,
      base: keep ? existing.base : JSON.stringify(draft),
      players: new Map([...data.starters, ...data.bench, ...data.reserves].map((p) => [p.person_id, p])),
    };
    renderLineup();
  }, undefined, () => renderOverview("lineup", {}, true));
}

async function saveLineup() {
  if (busy || !lineupCanEdit()) return;
  const editor = lineupEditor;
  const {data, draft, players, version} = editor;
  if (lineupProblem(draft, data, players)) return;
  let acceptedVersion = null;
  const controls = lineupContent.querySelector("fieldset");
  controls.disabled = true;
  await sendCommand("lineup.save", {...draft, expected_version: version}, data.ownership_id,
    (result) => { acceptedVersion = result.version; },
    (_status, response) => {
      if (response?.error === "stale_version") {
        editor.conflict = true;
      } else if (response?.error === "stale_ownership") {
        editor.conflict = true;
        editor.ownershipChanged = true;
        editor.note = lineupWords[locale].ownerChanged;
      } else if (response?.error === "deadline_or_window") {
        data.locked = true;
      } else {
        editor.note = lineupWords[locale].rejections[response?.reason] ?? navMessages[locale].error;
      }
    });
  if (acceptedVersion !== null) {
    editor.base = JSON.stringify(draft);
    editor.version = acceptedVersion;
    editor.note = lineupWords[locale].saved;
    editor.data.saved_template = {...draft};
    renderLineup();
    await loadLineup({replace: true, note: editor.note});
  } else if (!lineupPanel.hidden) {
    renderLineup();
  }
}

document.querySelector("#lineup-picker-close").addEventListener("click", () => lineupPicker.close());
