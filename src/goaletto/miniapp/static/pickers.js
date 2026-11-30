const pickerDialog = document.createElement("dialog");
pickerDialog.id = "choice-picker";
pickerDialog.className = "choice-picker";
const pickerSearch = document.createElement("input");
pickerSearch.type = "search";
pickerSearch.className = "picker-search";
const pickerOptions = document.createElement("div");
pickerOptions.className = "picker-options";
pickerOptions.setAttribute("role", "listbox");
pickerDialog.append(pickerSearch, pickerOptions);
document.body.append(pickerDialog);

let pickerFieldId = 0;
let activePicker = null;

function closePicker() {
  if (!activePicker) return;
  activePicker.trigger.setAttribute("aria-expanded", "false");
  activePicker = null;
  pickerWatcher.disconnect();
  pickerDialog.close();
}

function placePicker() {
  if (!activePicker) return;
  const {trigger} = activePicker;
  if (!trigger.getClientRects().length || trigger.matches(":disabled")) {
    closePicker();
    return;
  }
  const anchor = trigger.getBoundingClientRect();
  const viewport = window.visualViewport;
  const left = viewport?.offsetLeft ?? 0;
  const top = viewport?.offsetTop ?? 0;
  const width = viewport?.width ?? window.innerWidth;
  const height = viewport?.height ?? window.innerHeight;
  const inset = 16;
  const gap = 8;
  const below = top + height - inset - anchor.bottom - gap;
  const above = anchor.top - top - inset - gap;
  const upward = below < 210 && above > below;
  const available = upward ? above : below;
  const centered = available < 120 || anchor.bottom < top || anchor.top > top + height;
  const minWidth = pickerSearch.hidden ? 168 : 246;
  const panelWidth = Math.min(Math.max(anchor.width, minWidth), 304, width - 2 * inset);
  const panelLeft = Math.max(left + inset, Math.min(
    anchor.left + (anchor.width - panelWidth) / 2, left + width - inset - panelWidth,
  ));
  pickerDialog.style.width = `${panelWidth}px`;
  pickerDialog.style.left = `${panelLeft}px`;
  pickerDialog.style.maxHeight = `${Math.min(288, centered ? height - 2 * inset : available)}px`;
  pickerDialog.style.top = `${centered ? top + height / 2 : upward ? anchor.top - gap : anchor.bottom + gap}px`;
  pickerDialog.dataset.placement = centered ? "center" : upward ? "above" : "below";
}

function focusPickerOption(option) {
  if (!option) return;
  const previous = pickerOptions.querySelector('[tabindex="0"]');
  if (previous) previous.tabIndex = -1;
  option.tabIndex = 0;
  option.focus({preventScroll:true});
  option.scrollIntoView({block:"nearest"});
}

function renderPickerOptions(focus) {
  const {select, sync} = activePicker;
  const query = pickerSearch.value.trim().toLocaleLowerCase();
  const items = [];
  let selected = null;
  for (const option of select.options) {
    if (query && !option.label.toLocaleLowerCase().includes(query)) continue;
    const button = document.createElement("button");
    button.type = "button";
    button.className = "picker-option";
    button.textContent = option.label;
    button.tabIndex = -1;
    button.disabled = option.matches(":disabled");
    button.setAttribute("role", "option");
    button.setAttribute("aria-selected", String(option.selected));
    if (option.selected) selected = button;
    button.onclick = () => {
      const changed = select.selectedIndex !== option.index;
      select.selectedIndex = option.index;
      sync();
      closePicker();
      if (changed) {
        select.dispatchEvent(new Event("input", {bubbles:true}));
        select.dispatchEvent(new Event("change", {bubbles:true}));
      }
    };
    items.push(button);
  }
  pickerOptions.replaceChildren(...items);
  if (!items.length && select.dataset.pickerEmpty) {
    const empty = document.createElement("p");
    empty.className = "picker-empty";
    empty.setAttribute("role", "status");
    empty.textContent = select.dataset.pickerEmpty;
    pickerOptions.append(empty);
  }
  const start = selected ? items.indexOf(selected) : 0;
  const first = items.slice(start).find(item => !item.disabled) ??
    items.slice(0, start).reverse().find(item => !item.disabled);
  if (first) first.tabIndex = 0;
  if (focus) focusPickerOption(first);
  if (selected) pickerOptions.scrollTop = Math.max(0, selected.offsetTop - selected.offsetHeight);
}

const pickerWatcher = new MutationObserver(() => {
  if (activePicker && (activePicker.trigger.matches(":disabled") ||
      !activePicker.trigger.getClientRects().length)) closePicker();
});

function pickerField(label, select, className) {
  const field = document.createElement("div");
  field.className = className;
  const caption = document.createElement("span");
  caption.id = `picker-label-${++pickerFieldId}`;
  caption.textContent = label;
  const trigger = document.createElement("button");
  trigger.type = "button";
  trigger.className = "picker-trigger";
  trigger.setAttribute("aria-haspopup", "dialog");
  trigger.setAttribute("aria-expanded", "false");
  trigger.setAttribute("aria-controls", pickerDialog.id);
  const value = document.createElement("span");
  value.id = `picker-value-${pickerFieldId}`;
  trigger.setAttribute("aria-labelledby", `${caption.id} ${value.id}`);
  trigger.append(value);
  select.hidden = true;
  const sync = () => {
    value.textContent = select.selectedOptions[0]?.label ?? "—";
    trigger.disabled = select.disabled || !select.options.length;
  };
  sync();
  new MutationObserver(sync).observe(select, {
    childList:true, subtree:true, attributes:true, attributeFilter:["disabled", "label", "selected"],
  });
  select.addEventListener("change", sync);
  const open = () => {
    if (trigger.matches(":disabled") || pickerDialog.open) return;
    activePicker = {trigger, select, sync};
    const search = select.dataset.pickerSearch;
    pickerSearch.hidden = !search;
    pickerSearch.value = "";
    pickerSearch.autocapitalize = "none";
    pickerSearch.placeholder = search ?? "";
    pickerSearch.setAttribute("aria-label", search ?? label);
    pickerDialog.setAttribute("aria-label", label);
    pickerOptions.setAttribute("aria-label", label);
    trigger.setAttribute("aria-expanded", "true");
    placePicker();
    pickerDialog.showModal();
    renderPickerOptions(!search);
    pickerWatcher.observe(document.body, {
      childList:true, subtree:true, attributes:true, attributeFilter:["hidden", "disabled"],
    });
  };
  trigger.onclick = open;
  trigger.onkeydown = (event) => {
    if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
    event.preventDefault();
    open();
  };
  caption.onclick = () => { if (!trigger.matches(":disabled")) trigger.click(); };
  field.append(caption, trigger, select);
  return field;
}

pickerSearch.oninput = () => renderPickerOptions(false);
pickerDialog.addEventListener("keydown", (event) => {
  const keys = ["ArrowDown", "ArrowUp", "Home", "End"];
  const searching = event.target === pickerSearch;
  if (!keys.includes(event.key) || (searching && event.key !== "ArrowDown")) return;
  const options = [...pickerOptions.querySelectorAll("button:not(:disabled)")];
  if (!options.length) return;
  event.preventDefault();
  const index = options.indexOf(document.activeElement);
  const next = event.key === "Home" ? 0 : event.key === "End" ? options.length - 1
    : event.key === "ArrowUp" ? Math.max(0, index - 1) : Math.min(options.length - 1, index + 1);
  focusPickerOption(options[next]);
});
pickerDialog.addEventListener("click", (event) => {
  if (event.target !== pickerDialog) return;
  const bounds = pickerDialog.getBoundingClientRect();
  if (event.clientX < bounds.left || event.clientX > bounds.right ||
      event.clientY < bounds.top || event.clientY > bounds.bottom) closePicker();
});
pickerDialog.addEventListener("cancel", (event) => {
  event.preventDefault();
  closePicker();
});
window.addEventListener("resize", placePicker);
window.visualViewport?.addEventListener("resize", placePicker);

function halfHourOptions(minute, emptyLabel = "") {
  const select = document.createElement("select");
  const formatted = value => [Math.floor(value / 60), value % 60]
    .map(part => String(part).padStart(2, "0")).join(":");
  if (minute == null) {
    const placeholder = new Option(emptyLabel, "");
    placeholder.disabled = true;
    select.append(placeholder);
  }
  for (let start = 0; start < 1440; start += 30) {
    select.append(new Option(formatted(start), start));
    if (minute > start && minute < start + 30) {
      const saved = new Option(formatted(minute), minute);
      saved.disabled = true;
      select.append(saved);
    }
  }
  select.value = minute ?? "";
  return select;
}
