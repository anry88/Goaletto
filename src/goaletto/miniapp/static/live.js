const liveMatchPanel = document.querySelector("#live-match-panel");
const livePitch = document.querySelector("#live-pitch");
const liveCanvas = document.querySelector("#live-field");
const liveDraw = createLivePitch(liveCanvas);
const liveReducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
let liveSession = null;

const liveWords = {
  ru:{
    view:"Трансляция", text:"Текстовый режим", pitch:"Показать поле", back:"← Назад",
    stats:"Статистика", possession:"Владение", shots:"Удары", target:"В створ", corners:"Угловые", saves:"Сейвы",
    report:"Отчёт о матче", restart:"Повтор", current:"К текущим событиям",
    unavailable:"Трансляция недоступна.", scheduled:"До начала матча", cancelled:"Матч отменён",
    paused:"Матч приостановлен", first_half:"Первый тайм", half_time:"Перерыв",
    second_half:"Второй тайм", extra_break:"Перед дополнительным временем",
    extra_first_half:"Дополнительное время", extra_half_time:"Перерыв в дополнительное время",
    extra_second_half:"Дополнительное время", penalties:"Серия пенальти",
    full_time:"Матч завершён", abandoned:"Матч прерван", replay:"Повтор матча",
    field:"Схема поля и положения игроков",
    penaltyGoal:"Гол с пенальти", freeKickGoal:"Гол со штрафного",
    events:{goal:"Гол", save:"Сейв", wide:"Удар мимо", post:"Удар в каркас",
      throw_in:"Аут", direct_free_kick:"Штрафной",
      penalty_awarded:"Назначен пенальти", interception:"Перехват", corner:"Угловой", foul:"Фол", yellow:"Жёлтая карточка",
      red:"Удаление", injury:"Травма", substitution:"Замена", automatic_substitution:"Замена после травмы",
      replacement_unavailable:"Игрок покинул поле", emergency_goalkeeper:"Новый вратарь",
      tactic:"Изменена тактика", instruction:"Изменено указание", mentality:"Изменён настрой",
      half_time:"Перерыв", second_half_started:"Второй тайм начался",
      extra_time_announced:"Дополнительное время", extra_time_started:"Дополнительное время началось",
      extra_half_time:"Перерыв", extra_second_half_started:"Вторая часть дополнительного времени",
      penalties_started:"Серия пенальти", penalty_scored:"Пенальти реализован",
      penalty_missed:"Пенальти не реализован", full_time:"Финальный свисток", match_abandoned:"Матч прерван"},
  },
  en:{
    view:"Match broadcast", text:"Text mode", pitch:"Show pitch", back:"← Back",
    stats:"Statistics", possession:"Possession", shots:"Shots", target:"On target", corners:"Corners", saves:"Saves",
    report:"Match report", restart:"Replay", current:"Jump to latest",
    unavailable:"Broadcast unavailable.", scheduled:"Before kickoff", cancelled:"Match cancelled",
    paused:"Match paused", first_half:"First half", half_time:"Half-time",
    second_half:"Second half", extra_break:"Before extra time",
    extra_first_half:"Extra time", extra_half_time:"Extra-time interval",
    extra_second_half:"Extra time", penalties:"Penalty shootout",
    full_time:"Full-time", abandoned:"Match abandoned", replay:"Match replay",
    field:"Pitch diagram and player positions",
    penaltyGoal:"Penalty goal", freeKickGoal:"Free-kick goal",
    events:{goal:"Goal", save:"Save", wide:"Shot wide", post:"Off the woodwork",
      throw_in:"Throw-in", direct_free_kick:"Free kick",
      penalty_awarded:"Penalty awarded", interception:"Interception", corner:"Corner", foul:"Foul", yellow:"Yellow card",
      red:"Sent off", injury:"Injury", substitution:"Substitution", automatic_substitution:"Injury substitution",
      replacement_unavailable:"Player leaves the pitch", emergency_goalkeeper:"New goalkeeper",
      tactic:"Tactics changed", instruction:"Instruction changed", mentality:"Mentality changed",
      half_time:"Half-time", second_half_started:"Second half begins",
      extra_time_announced:"Extra time", extra_time_started:"Extra time begins",
      extra_half_time:"Interval", extra_second_half_started:"Second period of extra time",
      penalties_started:"Penalty shootout", penalty_scored:"Penalty scored",
      penalty_missed:"Penalty missed", full_time:"Final whistle", match_abandoned:"Match abandoned"},
  },
};

const liveEndPhase = {
  half_time:"half_time", extra_time_announced:"extra_break", extra_half_time:"extra_half_time",
  penalties_started:"penalties", full_time:"full_time", match_abandoned:"abandoned",
};
const liveShotEvents = new Set(["goal","save","wide","post"]);
const liveSubEvents = new Set(["substitution","automatic_substitution"]);
const liveTally = () => ({goals:0,penalties:0,shots:0,target:0,corners:0,saves:0});

function isLiveRoute(value) {
  return value?.view === "live-match" && developmentUuid.test(value.arg ?? "");
}

function resetLivePlayback(session) {
  session.frameIndex = 0;
  session.eventIndex = 0;
  session.frameStarted = false;
  session.minute = 0;
  session.lastEventMinute = 0;
  session.playedMinute = 0;
  session.pitchAction = null;
  session.motion = createLiveMovement();
  session.phase = null;
  session.action = null;
  session.lineups = {home:[],away:[]};
  session.tallies = {home:liveTally(),away:liveTally()};
  session.log = [];
  session.seen = new Set();
  session.vacancies = new Map();
  session.renderKey = "";
  for (const side of ["home","away"]) {
    session.lineups[side] = (session.starting?.[side] ?? []).map(player => ({...player}));
  }
  session.positions = livePitchLayout(session.lineups);
}

function receiveLive(session, data, requestedAt) {
  if (data.reset || data.match_id !== session.matchId) {
    session.cursor = 0;
    session.frames = [];
    session.frameIds.clear();
    session.starting = null;
    session.possessionMinutes.clear();
    session.possessionTotals.clear();
  }
  session.matchId = data.match_id;
  if (data.snapshot) {
    session.starting = data.snapshot;
    resetLivePlayback(session);
  }
  for (const frame of data.frames) {
    if (session.frameIds.has(frame.id)) continue;
    session.frames.push({...frame, from:Date.parse(frame.play_from), until:Date.parse(frame.play_until)});
    session.frameIds.add(frame.id);
    frame.home_possession_bps?.forEach((value,index) =>
      session.possessionMinutes.set(frame.from_minute+index+1,value));

  }
  if (data.possession) session.possessionTotals.set(
    data.possession.through_minute,data.possession.home_bps,
  );
  session.cursor = data.cursor;
  session.data = data;
  session.serverOffset = Date.parse(data.now) - (requestedAt+Date.now())/2;
  session.colors = liveTeamColors(data.teams);
}

function stopLiveMatch() {
  if (!liveSession) return;
  clearTimeout(liveSession.timer);
  liveSession.abort?.abort();
  liveSession.controlAbort?.abort();
  if (liveCommandConfirm.open) liveCommandConfirm.close();
  cancelAnimationFrame(liveSession.animation);
  liveSession = null;
}

function liveText(data, event) {
  const words = liveWords[locale];
  const label = event.kind === "goal" && event.restart === "penalty" ? words.penaltyGoal
    : event.kind === "goal" && event.restart === "free_kick" ? words.freeKickGoal
    : words.events[event.kind];
  if (!label) return "";
  if (event.kind === "direct_free_kick") return label;
  const defending = ["save","interception"].includes(event.kind);
  const side = defending ? (event.side === "home" ? "away" : "home") : event.side;
  const who = event.kind === "save" ? event.other_player_name
    : event.kind === "interception" ? null : event.player_name;
  const people = liveSubEvents.has(event.kind)
    ? [who,event.other_player_name].filter(Boolean).join(" → ") : who;
  return [label, people || data.teams[side]?.name].filter(Boolean).join(" · ");
}

function liveApplyEvent(session,event,at) {
  if (session.seen.has(event.id)) return;
  session.seen.add(event.id);
  session.lastEventMinute = Math.max(session.lastEventMinute,event.minute);
  const {kind,side} = event;
  if (pitchCues.has(kind)) session.pitchAction = {event,at};
  if (liveEndPhase[kind]) session.phase = liveEndPhase[kind];
  const tally = session.tallies[side];
  if (tally) {
    if (liveShotEvents.has(kind)) tally.shots++;
    if (kind === "goal" || kind === "save") tally.target++;
    if (kind === "goal") tally.goals++;
    if (kind === "corner") tally.corners++;
    if (kind === "save") session.tallies[side === "home" ? "away" : "home"].saves++;
    if (kind === "penalty_scored") tally.penalties++;
    const lineup = session.lineups[side];
    const index = lineup.findIndex(p => p.id === event.player_id);
    if (index !== -1 && kind === "emergency_goalkeeper") {
      lineup[index].position = "GK";
      session.positions = livePitchLayout(session.lineups);
    }
    if (index !== -1 && ["red","replacement_unavailable"].includes(kind)) {
      const [left] = lineup.splice(index,1);
      if (kind === "replacement_unavailable") session.vacancies.set(event.player_id,left.position);
      session.positions = livePitchLayout(session.lineups);
    }
    if (liveSubEvents.has(kind) && event.other_player_id) {
      const position = lineup[index]?.position ?? session.vacancies.get(event.player_id);
      if (position) {
        const incoming = {id:event.other_player_id, name:event.other_player_name, position};
        if (index === -1) lineup.push(incoming);
        else lineup[index] = incoming;
        session.vacancies.delete(event.player_id);
        session.positions = livePitchLayout(session.lineups);
      }
    }
  }
  const text = liveText(session.data,event);
  if (text) {
    session.log.push({minute:event.minute,text,id:event.id});
    session.action = {event,at,text};
  }
}

function liveAdvance(session,now) {
  while (session.frameIndex < session.frames.length) {
    const frame = session.frames[session.frameIndex];
    if (frame.from > now) break;
    if (!session.frameStarted) {
      session.frameStarted = true;
      session.phase = frame.phase ?? session.phase;
    }
    while (session.eventIndex < frame.events.length) {
      const event = frame.events[session.eventIndex];
      const at = frame.from + event.offset_ms;
      if (at > now) break;
      liveApplyEvent(session,event,at);
      session.eventIndex++;
    }
    const span = frame.until - frame.from;
    if (span > 0 && now < frame.until) {
      const current = frame.from_minute +
        Math.floor((frame.to_minute-frame.from_minute)*(now-frame.from)/span);
      session.playedMinute = Math.max(session.playedMinute,current);
      session.minute = Math.max(session.minute,current,session.lastEventMinute);
      return;
    }
    session.playedMinute = Math.max(session.playedMinute,frame.to_minute);
    session.minute = Math.max(frame.to_minute,session.lastEventMinute);
    session.frameIndex++;
    session.eventIndex = 0;
    session.frameStarted = false;
  }
}

function nextPitchCue(session,now) {
  const cutoff=now+7600;
  for (let i=session.frameIndex;i<session.frames.length;i++) {
    const frame=session.frames[i];
    if (frame.from>cutoff) break;
    const start=i===session.frameIndex?session.eventIndex:0;
    for (let j=start;j<frame.events.length;j++) {
      const event=frame.events[j], at=frame.from+event.offset_ms;
      if (at<now || at>cutoff || !pitchCues.has(event.kind)) continue;
      const next=frame.events[j+1];
      const samePlay=next && next.side===event.side && next.minute===event.minute;
      const direct=event.kind==="penalty_awarded" ? "penalty"
        : event.kind==="direct_free_kick" ? "free_kick" : null;
      const following=samePlay && (
        (direct && next.restart===direct && liveShotEvents.has(next.kind)) ||
        (event.kind==="corner" && (liveShotEvents.has(next.kind) || next.kind==="interception"))
      ) ? next : null;
      const foulRestart=event.kind==="foul" ? restartAfterFoul(frame.events,j) : null;
      return {event,at,following,followingAt:following ? frame.from+following.offset_ms : null,foulRestart};
    }
  }
  return null;
}

function restartAfterFoul(events,index) {
  const foul=events[index];
  let next=index+1;
  while (["yellow","red","emergency_goalkeeper"].includes(events[next]?.kind)) next++;
  const award=events[next], kick=events[next+1];
  const kind=award?.kind==="penalty_awarded" ? "penalty"
    : award?.kind==="direct_free_kick" ? "free_kick" : null;
  return kind && award.minute===foul.minute &&
    award.side===pitchOther(foul.side) && kick?.restart===kind &&
    kick.side===award.side && kick.minute===award.minute ? kick : null;
}

function viewedPossession(session) {
  let minute=0, units=0;
  for (const [measured,share] of session.possessionTotals) {
    if (measured<=session.playedMinute && measured>minute) {
      minute=measured;
      units=share*measured;
    }
  }
  while (minute<session.playedMinute && session.possessionMinutes.has(minute+1)) {
    units+=session.possessionMinutes.get(++minute);
  }
  if (!minute || minute!==session.playedMinute) return null;
  return Math.round(units/(minute*100));
}

function renderLiveMatch(session, now) {
  const words = liveWords[locale], data = session.data;
  const score = data.replay_available ? `${session.tallies.home.goals} : ${session.tallies.away.goals}` : "—";
  const phase = session.replayAt !== null ? session.phase
    : data.status === "paused" ? "paused" : session.phase ?? data.status;
  const recent = session.action && now-session.action.at < 4000 ? session.action : null;
  const stamp = [data.replay_available ? `${session.minute}′` : "", words[phase]].filter(Boolean).join(" · ");
  const penalties = ["penalties","full_time"].includes(phase) &&
    (session.tallies.home.penalties + session.tallies.away.penalties ||
      session.seen.size && session.log.some(item => item.text.startsWith(words.events.penalties_started)));
  const penText = penalties
    ? `${languages[locale].penalties} ${session.tallies.home.penalties} : ${session.tallies.away.penalties}` : "";
  const share = viewedPossession(session);
  const key = [locale,score,stamp,penText,share,recent?.event.id,session.log.length,session.replayAt !== null,
    data.revision,session.textMode].join("|");
  if (key !== session.renderKey) {
    session.renderKey = key;
    document.querySelector("#live-score").textContent = score;
    document.querySelector("#live-time").textContent = stamp;
    const possession = document.querySelector("#live-possession");
    possession.hidden = share === null;
    if (share !== null) {
      possession.querySelector(".live-possession-label").textContent = words.possession;
      possession.querySelector(".live-possession-home").textContent = `${share}%`;
      possession.querySelector(".live-possession-away").textContent = `${100-share}%`;
      possession.style.setProperty("--share",`${share}%`);
      possession.style.setProperty("--home-kit",session.colors.home);
      possession.style.setProperty("--away-kit",session.colors.away);
    }
    document.querySelector("#live-penalties").textContent = penText;
    document.querySelector("#live-penalties").hidden = !penText;
    document.querySelector("#live-home").textContent = data.teams.home.name;
    document.querySelector("#live-away").textContent = data.teams.away.name;
    document.querySelector("#live-home").style.setProperty("--team-color",session.colors.home);
    document.querySelector("#live-away").style.setProperty("--team-color",session.colors.away);
    document.querySelector("#live-episode").textContent = recent?.text ?? "";
    document.querySelector("#live-episode").hidden = !recent;
    livePitch.hidden = session.textMode;
    liveControls.hidden = !data.match_id || session.replayAt !== null;
    document.querySelector("#live-mode").textContent = session.textMode ? words.pitch : words.text;
    document.querySelector("#live-mode").hidden = !liveDraw;
    const events = document.querySelector("#live-events");
    events.replaceChildren(...session.log.slice(-12).reverse().map(item => {
      const li = developmentElement("li");
      li.append(developmentElement("span",`${item.minute}′`),document.createTextNode(item.text));
      return li;
    }));
    events.hidden = !session.log.length;
    const stats = [["shots",words.shots], ["target",words.target], ["corners",words.corners], ["saves",words.saves]];
    document.querySelector("#live-stat-lines").replaceChildren(reportDetails(stats.map(([id,label]) =>
      [label,`${session.tallies.home[id]} : ${session.tallies.away[id]}`])));
    const actions = document.querySelector("#live-actions");
    actions.replaceChildren();
    if (data.status === "finished" && (phase === "full_time" || !data.replay_available)) {
      actions.append(asLink(words.report, () => openDevelopment({view:"report",arg:session.id})));
      if (session.frames.some(frame => frame.kind === "tick")) actions.append(asLink(words.restart, () => {
        const start = session.frames.find(frame => frame.kind === "tick").from;
        session.replayAt = start - performance.now();
        resetLivePlayback(session);
      }));
    }
    if (session.replayAt !== null) actions.append(asLink(words.current, () => {
      session.replayAt = null;
      resetLivePlayback(session);
    }));
  }
  if (!session.textMode && liveDraw && performance.now()-session.lastDraw >= 33) {
    session.lastDraw = performance.now();
    const active = !liveReducedMotion.matches && ![
      "paused","full_time","abandoned","cancelled","half_time","extra_break","extra_half_time",
    ].includes(phase);
    const scene = session.motion({
      time:now, formation:session.positions, cue:nextPitchCue(session,now),
      action:session.pitchAction,
      homeShare:(session.possessionMinutes.get(session.playedMinute+1) ??
        data.possession?.home_bps ?? 5000)/10000,
      active,phase,
    });
    const highlight=recent?.event.kind==="foul" && now-recent.at>1200 ? null : recent;
    liveDraw(scene,session.colors,highlight);
  }
}

function animateLive(session) {
  if (session !== liveSession) return;
  if (document.visibilityState === "visible") {
    const now = session.replayAt !== null ? session.replayAt + performance.now() : Date.now()+session.serverOffset;
    liveAdvance(session,now);
    renderLiveMatch(session,now);
  }
  session.animation = requestAnimationFrame(() => animateLive(session));
}

async function pollLive(session) {
  if (session !== liveSession) return;
  let delay = 5000;
  if (document.visibilityState === "visible") {
    const at = Date.now();
    const controller = new AbortController();
    session.abort = controller;
    const timeout = setTimeout(() => controller.abort(),8000);
    try {
      const response = await fetch(`/api/v1/match/${session.id}/live?after=${session.cursor}`, {
        signal:controller.signal,headers:{Authorization:`Telegram ${launch}`},
        mode:"same-origin",credentials:"omit",cache:"no-store",
      });
      if (session !== liveSession) return;
      if (response.status === 401 || response.status === 403 || response.status === 404) {
        showNotice(response.status === 401 ? "expired" : "denied");
        return;
      }
      if (response.ok) {
        const data = await response.json();
        if (session !== liveSession) return;
        if (data.ownership_id !== ownerId) { await loadHome({keep:true}); return; }
        receiveLive(session,data,at);
        refreshLiveControls(session);
        session.backoff = 0;
      } else if (response.status === 429) {
        delay = Math.max(delay,(Number(response.headers.get("Retry-After")) || 10)*1000);
      }
    } catch {
      session.backoff = Math.min(session.backoff+1,3);
      delay *= 1 + session.backoff;
    } finally {
      clearTimeout(timeout);
      if (session.abort === controller) session.abort = null;
    }
  }
  if (session !== liveSession || ["finished","abandoned","cancelled"].includes(session.data.status)) return;
  clearTimeout(session.timer);
  session.timer = setTimeout(() => pollLive(session),delay);
}

function loadLiveMatch(id) {
  if (liveSession?.id === id) {
    if (!liveSession.abort) {
      clearTimeout(liveSession.timer);
      pollLive(liveSession);
    }
    return;
  }
  const at = Date.now();
  return request(`/api/v1/match/${id}/live`, (data) => {
    const words = liveWords[locale];
    stopLiveMatch();
    const session = {id,cursor:0,frames:[],frameIds:new Set(),starting:null,
      possessionMinutes:new Map(),possessionTotals:new Map(),
      textMode:!liveDraw || liveReducedMotion.matches,replayAt:null,backoff:0,lastDraw:-Infinity};
    resetLivePlayback(session);
    receiveLive(session,data,at);
    liveSession = session;
    setRoute("live-match",id);
    showPanel(liveMatchPanel);
    document.querySelector("#live-title").textContent = words.view;
    document.querySelector("#live-back").textContent = words.back;
    document.querySelector("#live-back").onclick = goBack;
    document.querySelector("#live-stat-title").textContent = words.stats;
    liveCanvas.setAttribute("aria-label",words.field);
    mountLiveControls(session);
    const mode = document.querySelector("#live-mode");
    mode.onclick = () => {
      session.textMode = !session.textMode;
      livePitch.hidden = session.textMode;
    };
    animateLive(session);
    if (!["finished","abandoned","cancelled"].includes(data.status)) {
      session.timer = setTimeout(() => pollLive(session),5000);
    }
  }, undefined, () => {
    sectionFrame("match");
    document.querySelector("#section-title").textContent = liveWords[locale].view;
    sectionNote.textContent = liveWords[locale].unavailable;
  });
}
