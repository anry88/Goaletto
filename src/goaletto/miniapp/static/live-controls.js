const liveControls = document.querySelector("#live-controls-panel");
const liveControlContent = document.querySelector("#live-controls-content");
const liveControlNotice = document.querySelector("#live-controls-notice");
const liveCommandConfirm = document.querySelector("#live-command-confirm");

const liveControlWords = {
  ru:{
    title:"Управление командой", action:"Действие", substitution:"Замена", windows:"Окна замен",
    tactics:"Тактика", mentality:"Настрой", instruction:"Указание",
    outgoing:"Уходит", incoming:"Выходит", player:"Игрок", selection:"Выбери действие",
    choose:"Выбери вариант", form:"форма", energy:"энергия", until:"Принять до",
    period:"Применение", break:"При возобновлении игры", reserved:"в резерве",
    closed:"Окно команд закрыто.", used:"Лимиты", noActions:"Доступные изменения исчерпаны.",
    review:"Подтвердить команду", rejected:"Команда отклонена. Проверь актуальное окно.",
    unavailable:"Команды недоступны. Обнови экран.", statuses:{accepted:"Принято",applied:"Применено",cancelled:"Отменено"},
  },
  en:{
    title:"Team controls", action:"Action", substitution:"Substitution", windows:"Substitution windows",
    tactics:"Tactics", mentality:"Mentality", instruction:"Instruction",
    outgoing:"Off", incoming:"On", player:"Player", selection:"Choose an action",
    choose:"Choose an option", form:"form", energy:"energy", until:"Accept until",
    period:"Takes effect", break:"When play resumes", reserved:"reserved",
    closed:"The command window has closed.", used:"Limits", noActions:"No changes remain available.",
    review:"Confirm command", rejected:"Command rejected. Check the current window.",
    unavailable:"Controls unavailable. Refresh the screen.", statuses:{accepted:"Accepted",applied:"Applied",cancelled:"Cancelled"},
  },
};

function liveCommandPeriod(data) {
  return data.halftime ? liveControlWords[locale].break
    : `${(data.target-1)*3+1}′–${data.target*3}′`;
}

function livePlayerCaption(player) {
  const l = liveControlWords[locale];
  return `${player.name} · ${player.position} · ${l.form} ${player.form}/10 · ${l.energy} ${player.energy}%`;
}

function controlChoices(label, values, selected, changed) {
  const choice = document.createElement("select");
  choice.append(new Option(liveControlWords[locale].choose,""));
  for (const [key, text] of values) choice.append(new Option(text,key));
  choice.value = values.some(([key]) => key === selected) ? selected : "";
  choice.onchange = () => changed(choice.value);
  return trainingField(label,choice);
}

function commandDraft(data,draft) {
  const {kind, player, value} = draft, l = liveControlWords[locale], lLineup = lineupWords[locale];
  if (kind === "substitution") {
    const group = data.options[kind].find(item => item.outgoing.id === player);
    const incoming = group?.incoming.find(item => item.id === value);
    return incoming ? {
      payload:{outgoing_id:player,incoming_id:value},
      rows:[[l.outgoing,livePlayerCaption(group.outgoing)],[l.incoming,livePlayerCaption(incoming)]],
    } : null;
  }
  if (kind === "instruction") {
    const group = data.options[kind].find(item => item.player.id === player);
    return group?.options.includes(value) ? {
      payload:{player_id:player,instruction:value},
      rows:[[l.player,livePlayerCaption(group.player)],[l[kind],lLineup.moves[value]]],
    } : null;
  }
  if (!data.options[kind]?.includes(value)) return null;
  return kind === "tactics" ? {
    payload:{tactic:value}, rows:[[l[kind],lLineup.tactics[value]]],
  } : {
    payload:{mentality:value}, rows:[[l[kind],lLineup.mentalities[value]]],
  };
}

function liveCommandNotice(text) {
  liveControlNotice.textContent = text;
  liveControlNotice.hidden = !text;
}

function confirmLiveCommand(session,data,kind,command) {
  const l = liveControlWords[locale];
  const text = managementWords[locale];
  document.querySelector("#live-command-title").textContent = l[kind];
  const status = developmentElement("p", "", "player-meta");
  status.setAttribute("role","status");
  const button = asLink(text.confirm, async () => {
    let answer;
    let wasRejected = false;
    const params = {kind,match_id:data.match_id,target:data.target,halftime:data.halftime,payload:command.payload};
    await sendCommand("match.command",params,data.ownership_id,result => { answer = result; }, () => {
      wasRejected = true;
      status.textContent = l.rejected;
      button.disabled = true;
    });
    if (liveSession !== session) return;
    if (wasRejected) {
      button.disabled = true;
      refreshLiveControls(session);
    } else if (answer) {
      liveCommandConfirm.close();
      session.notedReceipt = answer.id;
      liveCommandNotice(`${l.statuses[answer.status]} · ${liveCommandPeriod(data)}`);
      session.commandDraft = {};
      session.controlsKey = "";
      refreshLiveControls(session);
    } else if (!connectionNotice.hidden) {
      status.textContent = connectionNotice.textContent;
    }
  });
  button.className = "action";
  document.querySelector("#live-command-content").replaceChildren(
    reportDetails([[l.period, liveCommandPeriod(data)],...command.rows]), button,
    asLink(text.cancel, () => liveCommandConfirm.close()), status);
  liveCommandConfirm.showModal();
}

function renderLiveControls(session,data) {
  const l = liveControlWords[locale], ll = lineupWords[locale];
  const draft = session.commandDraft;
  liveControlContent.replaceChildren();
  if (data.target && data.deadline) {
    const deadline = new Date(data.deadline).toLocaleTimeString(locale,{
      timeZone:data.timezone_name,hour:"2-digit",minute:"2-digit",second:"2-digit",
    });
    liveControlContent.append(reportDetails([[l.period,liveCommandPeriod(data)],[l.until,deadline]]));
  }
  if (!data.open) liveControlContent.append(developmentElement("p",l.closed,"player-meta"));
  const options = Object.entries(data.options ?? {}).filter(([,items]) => items.length);
  if (data.open && !options.length) liveControlContent.append(developmentElement("p",l.noActions));
  if (data.open && options.length) {
    if (!options.some(([key]) => key === draft.kind)) {
      draft.kind = options[0][0];
      draft.player = draft.value = "";
    }
    const swap = (key,value) => {
      draft[key] = value;
      if (key === "kind") draft.player = "";
      if (key !== "value") draft.value = "";
      renderLiveControls(session,data);
    };
    liveControlContent.append(controlChoices(l.action,options.map(([key]) => [key,l[key]]),
      draft.kind, value => { if (value) swap("kind",value); }));
    const items = data.options[draft.kind];
    if (draft.kind === "substitution" || draft.kind === "instruction") {
      const substitution = draft.kind === "substitution";
      const card = item => substitution ? item.outgoing : item.player;
      liveControlContent.append(controlChoices(substitution ? l.outgoing : l.player,
        items.map(item => [card(item).id,livePlayerCaption(card(item))]),draft.player,
        value => swap("player",value)));
      const group = items.find(item => card(item).id === draft.player);
      const values = group && (substitution
        ? group.incoming.map(player => [player.id,livePlayerCaption(player)])
        : group.options.map(value => [value,ll.moves[value]]));
      if (values) liveControlContent.append(controlChoices(substitution ? l.incoming : l.instruction,
        values,draft.value,value => swap("value",value)));
    } else {
      const names = draft.kind === "tactics" ? ll.tactics : ll.mentalities;
      liveControlContent.append(controlChoices(l[draft.kind],items.map(value => [value,names[value]]),
        draft.value,value => swap("value",value)));
    }
    const command = commandDraft(data,draft);
    const confirm = asLink(l.review,() => confirmLiveCommand(session,data,draft.kind,command));
    confirm.disabled = !command;
    liveControlContent.append(confirm);
  }
  if (data.limits) {
    const limits = Object.entries(data.limits).filter(([,row]) => row[2] !== null);
    liveControlContent.append(financeSection(l.used,[reportDetails(limits.map(([key,[used,projected,max]]) =>
      [l[key],`${used}/${max}${projected>used ? ` · ${projected-used} ${l.reserved}` : ""}`]))]));
  }
  if (data.recent.length) liveControlContent.append(reportDetails(data.recent.map(
    receipt => [l[receipt.kind],`${l.statuses[receipt.status]} · ${(receipt.tick-1)*3+1}′–${receipt.tick*3}′`],
  )));
}

async function refreshLiveControls(session) {
  const id = session.data.match_id;
  if (!id || liveControls.hidden || !liveControls.open || session.controlAbort || document.hidden) return;
  const controller = new AbortController();
  session.controlAbort = controller;
  const timeout = setTimeout(() => controller.abort(),8000);
  try {
    const response = await fetch(`/api/v1/game/live-controls?id=${id}`,{
      signal:controller.signal,headers:{Authorization:`Telegram ${launch}`},
      mode:"same-origin",credentials:"omit",cache:"no-store",
    });
    if (liveSession !== session || !response.ok) return;
    const data = await response.json();
    if (liveSession !== session || data.ownership_id !== ownerId || data.match_id !== id) return;
    const confirmed = data.recent.find(item => item.id === session.notedReceipt);
    if (confirmed && confirmed.status !== "accepted") liveCommandNotice("");
    const key = JSON.stringify([locale,data]);
    if (key !== session.controlsKey) {
      session.controlsKey = key;
      renderLiveControls(session,data);
    }
  } catch {
    if (liveSession === session && !session.controlsKey) liveCommandNotice(liveControlWords[locale].unavailable);
  } finally {
    clearTimeout(timeout);
    session.controlAbort = null;
  }
}

function mountLiveControls(session) {
  document.querySelector("#live-controls-title").textContent = liveControlWords[locale].title;
  liveControlContent.replaceChildren();
  liveCommandNotice("");
  liveControls.open = false;
  session.commandDraft = {};
  liveControls.ontoggle = () => { if (liveControls.open) refreshLiveControls(session); };
}
