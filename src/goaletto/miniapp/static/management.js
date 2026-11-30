const managementPanel = document.querySelector("#management-panel");
const managementContent = document.querySelector("#management-content");
const managementNotice = document.querySelector("#management-notice");
const managementConfirm = document.querySelector("#management-confirm");
const managementWords = {
  ru: {back:"← Назад", confirm:"Подтвердить", cancel:"Назад",
    changed:"Условия изменились или действие недоступно. Обнови экран.",
    invalid:"Проверь введённые данные.", refresh:"Обновить", saved:"Изменения сохранены."},
  en: {back:"← Back", confirm:"Confirm", cancel:"Back",
    changed:"Terms changed or the action is unavailable. Refresh the screen.",
    invalid:"Check the entered information.", refresh:"Refresh", saved:"Changes saved."},
};

function managementFrame(target, title, note = "") {
  const {view, arg, ...params} = target;
  setRoute(view, arg, params);
  showPanel(managementPanel);
  document.querySelector("#management-title").textContent = title;
  const back = document.querySelector("#management-back");
  back.textContent = managementWords[locale].back;
  back.onclick = goBack;
  managementMessage(note);
  managementContent.replaceChildren();
}

function managementMessage(note) {
  managementNotice.textContent = note;
  managementNotice.hidden = !note;
}

function managementDialog(data, {title, rows, hint, kind, params, done, input, rejected, confirm}) {
  const words = managementWords[locale];
  document.querySelector("#management-confirm-title").textContent = title;
  const body = document.querySelector("#management-confirm-content");
  const status = developmentElement("p", "", "player-meta");
  status.setAttribute("role", "status");
  const save = asLink(confirm ?? words.confirm, async () => {
    const payload = typeof params === "function" ? params() : params;
    if (!payload) { status.textContent = words.invalid; return; }
    let outcome;
    await sendCommand(kind, payload, data.ownership_id, (result) => { outcome = result; },
      (_status, error) => { status.textContent = rejected?.(error) ?? words.changed; });
    if (outcome !== undefined) {
      managementConfirm.close();
      await done(outcome);
    } else if (!connectionNotice.hidden) {
      status.textContent = connectionNotice.textContent;
    }
  });
  save.className = "action";
  body.replaceChildren(reportDetails(rows), ...(hint ? [developmentElement("p", hint, "player-meta")] : []),
    ...(input ? [input] : []), save, asLink(words.cancel, () => managementConfirm.close()), status);
  managementConfirm.showModal();
}
