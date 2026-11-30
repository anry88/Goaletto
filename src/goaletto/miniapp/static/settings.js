const settingsViews = ["settings", "country", "rename", "stars"];
const settingsWords = {
  ru: {
    local:"Местное время", kickoff:"Предпочитаемое начало матчей", save:"Сохранить",
    timezoneHint:"Укажи часовой пояс, например Europe/Belgrade.",
    delivery:"Бот сейчас не может доставлять напоминания.",
    countryHint:"Выбор страны окончательный и применяется к будущим выпускам академии.",
    countryFind:"Название или код страны", countryPick:"Выбери страну", countrySet:"Страна выбрана.",
    currentName:"Текущее название", newName:"Новое название", keep:"Оставить текущее",
    tryName:"Выбрать название", editName:"Изменить вариант", check:"Предпросмотр",
    apply:"Сохранить название", nameDone:"Название клуба изменено.",
    nameHint:"От 2 до 30 символов. Латинские буквы, цифры, пробел, дефис, апостроф и точка.",
    invalidName:"Это название недоступно. Проверь правила и попробуй другое.",
    offseason:"Переименование доступно в межсезонье.", credits:"Попыток переименования",
    rename:"Переименование клуба", vip:"VIP клуба", buy:"Купить", stars:"Stars",
    vipUntil:"VIP до", order:"Заказ", orders:"Заказы", payments:"Платежи", date:"Дата",
    price:"Стоимость", state:"Статус", expires:"Срок действия", reason:"Причина",
    renameInfo:"Одна попытка переименования в межсезонье.", vipInfo:"VIP на один календарный месяц.",
    disabled:"Оплата Stars на тестовом боте выключена.", owned:"Уже доступно", noClub:"Для покупки нужен клуб.",
    openInvoice:"Открыть счёт", noInvoice:"Клиент Telegram не поддерживает открытие счёта.",
    pending:"Ожидаем подтверждение оплаты от Telegram.", cancelled:"Счёт закрыт.",
    error:"Не удалось открыть или оплатить счёт.", receipt:"Оплата подтверждена.",
    support:"Поддержка", ask:"Запросить возврат", answer:"Ответить", question:"Вопрос поддержки",
    supportSaved:"Запрос сохранён.", supportDisabled:"Новые запросы поддержки пока недоступны.",
    reference:"Номер", refundApproved:"Возврат одобрен", unknownProduct:"Платёж",
    status:{created:"Ожидает оплаты", approved:"Проверяется оплата", paid:"Оплачен",
      cancelled:"Отменён", expired:"Срок истёк", delivered:"Покупка получена",
      unfulfilled:"Услуга не выдана", refunded:"Возвращён", pending:"На рассмотрении",
      info:"Нужно уточнение", rejected:"Отклонён", processing:"Возврат обрабатывается",
      unknown:"Исход возврата уточняется", failed:"Возврат не подтверждён"},
  },
  en: {
    local:"Local time", kickoff:"Preferred kickoff", save:"Save",
    timezoneHint:"Enter a time zone such as Europe/Belgrade.",
    delivery:"The bot cannot deliver reminders right now.",
    countryHint:"The choice is permanent and applies to future academy intakes.",
    countryFind:"Country name or code", countryPick:"Choose a country", countrySet:"Country saved.",
    currentName:"Current name", newName:"New name", keep:"Keep current name",
    tryName:"Choose a name", editName:"Edit name", check:"Preview",
    apply:"Save name", nameDone:"Club name updated.",
    nameHint:"Use 2 to 30 characters. Latin letters, digits, spaces, hyphens, apostrophes and periods.",
    invalidName:"This name is unavailable. Check the rules and try another.",
    offseason:"Renaming is available in the offseason.", credits:"Rename credits",
    rename:"Club rename", vip:"Club VIP", buy:"Buy", stars:"Stars",
    vipUntil:"VIP until", order:"Order", orders:"Orders", payments:"Payments", date:"Date",
    price:"Price", state:"Status", expires:"Expires", reason:"Reason",
    renameInfo:"One rename credit for use in the offseason.", vipInfo:"VIP status for one calendar month.",
    disabled:"Stars checkout is disabled on the test bot.", owned:"Already available", noClub:"A club is required to buy.",
    openInvoice:"Open invoice", noInvoice:"This Telegram client cannot open invoices.",
    pending:"Awaiting payment confirmation from Telegram.", cancelled:"Invoice closed.",
    error:"Couldn't open or pay the invoice.", receipt:"Payment confirmed.",
    support:"Support", ask:"Request a refund", answer:"Reply", question:"Question from support",
    supportSaved:"Request saved.", supportDisabled:"New support requests are unavailable.",
    reference:"Reference", refundApproved:"Refund approved", unknownProduct:"Payment",
    status:{created:"Awaiting payment", approved:"Checking payment", paid:"Paid", cancelled:"Cancelled",
      expired:"Expired", delivered:"Delivered", unfulfilled:"Not delivered", refunded:"Refunded",
      pending:"Under review", info:"More information needed", rejected:"Rejected", processing:"Refund processing",
      unknown:"Refund outcome pending", failed:"Refund unconfirmed"},
  },
};

function isSettingsView(view) {
  return settingsViews.includes(view);
}

function validSettingsRoute({view, page}) {
  return view === "stars" ? {view, page:Number.isInteger(page) && page >= 0 && page <= 9999 ? page : 0}
    : {view};
}

async function saveSetting(data, kind, params, done, rejectText) {
  let result;
  await sendCommand(kind, params, data.ownership_id, (value) => { result = value; },
    () => managementMessage(rejectText ?? managementWords[locale].changed));
  if (result !== undefined) await done(result);
}

function preferenceEditor(data) {
  const l = settingsWords[locale], nav = navMessages[locale];
  const form = developmentElement("form", null, "market-filter");
  const zone = document.createElement("input");
  zone.type = "text";
  zone.maxLength = 64;
  zone.required = true;
  zone.value = data.timezone_name;
  zone.setAttribute("list", "kickoff-zones");
  zone.autocapitalize = "none";
  const zones = document.createElement("datalist");
  zones.id = "kickoff-zones";
  for (const value of data.zones) zones.append(new Option(value));
  const time = document.createElement("input");
  time.type = "time";
  const minute = data.preferred_kickoff_minute;
  if (minute != null) time.value = `${String(Math.floor(minute / 60)).padStart(2,"0")}:${String(minute % 60).padStart(2,"0")}`;
  const save = developmentElement("button", l.save, "action");
  save.type = "submit";
  form.append(trainingField(nav.timeZone, zone), zones, trainingField(l.kickoff, time), save);
  form.onsubmit = (event) => {
    event.preventDefault();
    const parts = time.value.split(":").map(Number);
    const params = {};
    if (zone.value.trim() !== data.timezone_name) params.zone = zone.value.trim();
    if (time.value && parts[0] * 60 + parts[1] !== minute) params.minute = parts[0] * 60 + parts[1];
    if (Object.keys(params).length) saveSetting(data, "settings.kickoff", params,
      () => loadSettings({view:"settings"}, managementWords[locale].saved), l.timezoneHint);
  };
  return form;
}

function renderSettings(data) {
  const l = settingsWords[locale], nav = navMessages[locale];
  const language = document.createElement("select");
  language.append(new Option("Русский", "ru"), new Option("English", "en"));
  language.value = data.locale;
  language.onchange = () => saveSetting(data, "settings.language", {desired:language.value}, (result) => {
    setLocale(result.locale);
    return loadSettings({view:"settings"}, managementWords[locale].saved);
  });
  const reminder = document.createElement("input");
  reminder.type = "checkbox";
  reminder.checked = data.reminders_enabled;
  reminder.disabled = !data.has_ownership;
  reminder.onchange = () => {
    const enabled = reminder.checked;
    reminder.checked = data.reminders_enabled;
    saveSetting(data, "settings.reminders", {enabled},
      () => loadSettings({view:"settings"}, managementWords[locale].saved));
  };
  managementContent.append(trainingField(nav.language, language), preferenceEditor(data),
    reportDetails([[l.local, trainingTime(data.observed_at, data.timezone_name)]]),
    trainingField(nav.reminders, reminder));
  if (!data.bot_available) managementContent.append(developmentElement("p", l.delivery, "player-meta"));
  if (data.vip_until) managementContent.append(reportDetails([[l.vipUntil, trainingTime(data.vip_until,data.timezone_name)]]));
  const links = developmentElement("nav", null, "section-grid market-navigation");
  for (const view of ["country", "rename", "stars", "feedback"]) {
    links.append(asLink(sectionTitle(view, locale), () => openDevelopment({view})));
  }
  managementContent.append(links);
}

function renderCountry(data) {
  const l = settingsWords[locale];
  const current = data.countries.find((item) => item.code === data.country_code);
  if (current) {
    managementContent.append(reportDetails([[sectionTitle("country",locale), current.label]]));
    return;
  }
  const query = document.createElement("input");
  query.type = "search";
  const list = document.createElement("select");
  function filter() {
    const key = query.value.trim().toLocaleLowerCase(locale);
    list.replaceChildren(new Option(l.countryPick, ""));
    for (const item of data.countries) {
      if (!key || item.label.toLocaleLowerCase(locale).includes(key) || item.code.toLowerCase() === key) {
        list.append(new Option(item.label,item.code));
      }
    }
    save.disabled = true;
  }
  const save = asLink(l.save, () => managementDialog(data, {
    title:sectionTitle("country",locale), rows:[[data.club_name, list.selectedOptions[0].textContent]],
    hint:l.countryHint, kind:"club.country", params:{country_code:list.value},
    done:() => loadSettings({view:"country"},l.countrySet),
  }));
  query.oninput = filter;
  list.onchange = () => { save.disabled = !list.value; };
  filter();
  managementContent.append(trainingField(l.countryFind, query), trainingField(l.countryPick, list), save);
}

function renameAction(data, kind, resultText) {
  return saveSetting(data, "club.rename.action", {kind, draft_id:data.draft_id},
    () => loadSettings({view:"rename"}, resultText));
}

function renderRename(data) {
  const l = settingsWords[locale];
  managementContent.append(reportDetails([[l.currentName,data.name],[l.credits,data.credit ? 1 : 0]]));
  if (!data.allowed) {
    if (!data.offseason) managementContent.append(developmentElement("p", l.offseason, "player-meta"));
    if (!data.credit) managementContent.append(asLink(sectionTitle("stars",locale), () => openDevelopment({view:"stars"})));
    return;
  }
  if (data.state === "input") {
    const form = document.createElement("form");
    const input = document.createElement("input");
    input.required = true;
    input.maxLength = 30;
    input.autocomplete = "off";
    const submit = developmentElement("button", l.check, "action");
    submit.type = "submit";
    form.append(trainingField(l.newName,input), developmentElement("p", l.nameHint, "player-meta"),submit);
    form.onsubmit = (event) => {
      event.preventDefault();
      if (input.value.trim()) saveSetting(data,"club.rename.submit",
        {value:input.value.trim(), expected_draft_id:data.draft_id},
        () => loadSettings({view:"rename"}), l.invalidName);
    };
    managementContent.append(form);
  } else if (data.state === "preview") {
    managementContent.append(reportDetails([[l.newName,data.candidate]]),
      asLink(l.apply, () => managementDialog(data,{
        title:l.apply, rows:[[l.currentName,data.name],[l.newName,data.candidate]],
        kind:"club.rename.action", params:{kind:"confirm", draft_id:data.draft_id},
        done:(result) => loadSettings({view:"rename"}, result.state === "done" ? l.nameDone : managementWords[locale].changed),
      })),
      asLink(l.editName, () => renameAction(data,"input")));
  } else {
    managementContent.append(asLink(l.tryName, () => renameAction(data,"input")));
  }
  if (data.state !== "declined") managementContent.append(asLink(l.keep, () => renameAction(data,"keep")));
}

function checkoutResult(result) {
  const l = settingsWords[locale];
  if (!result.invoice_url) return loadSettings({view:"stars"}, l.status[result.status] ?? l.pending);
  if (typeof telegram?.openInvoice !== "function" || telegram.isVersionAtLeast?.("6.1") === false) {
    return loadSettings({view:"stars"}, l.noInvoice);
  }
  try {
    telegram.openInvoice(result.invoice_url, (status) => {
      if (route.view !== "stars") return;
      const message = status === "cancelled" ? l.cancelled : status === "failed" ? l.error : l.pending;
      checkStarsReceipt(result.id, message, status === "paid" || status === "pending" ? 3 : 0);
    });
  } catch {
    return loadSettings({view:"stars"}, l.error);
  }
}

function checkStarsReceipt(order, message, retries) {
  const l = settingsWords[locale];
  function observe(data) {
    const receipt = data.payments.find((payment) => payment.order_id === order);
    if (receipt) {
      managementMessage(receipt.refunded_at ? l.status.refunded
        : receipt.status === "delivered" ? l.receipt : l.status.unfulfilled);
    } else if (retries > 0) {
      setTimeout(() => {
        if (route.view === "stars" && route.page === 0) checkStarsReceipt(order,message,retries-1);
      }, 1800);
    }
  }
  return loadSettings({view:"stars"}, message, observe);
}

function starsSupport(data, payment, answer) {
  const l = settingsWords[locale];
  const input = document.createElement("textarea");
  input.maxLength = 1000;
  const scope = {...data, ownership_id:null};
  managementDialog(scope, {
    title:answer ? l.answer : l.ask,
    rows:[[l.reference,payment.id]], hint:answer ? payment.support.question : "",
    input:trainingField(answer ? l.answer : l.reason,input),
    kind:answer ? "stars.support.answer" : "stars.support",
    params:() => input.value.trim() && (answer
      ? {request_id:payment.support.id,text:input.value.trim()}
      : {payment_id:payment.id,reason:input.value.trim()}),
    done:() => loadSettings(route,l.supportSaved),
  });
}

function renderStars(target, data) {
  const l = settingsWords[locale];
  const product = (key) => key === "vip" || key === "rename" ? l[key] : l.unknownProduct;
  const amount = (value) => `${value} ${l.stars}`;
  if (!target.page) {
    if (!data.checkout_enabled) managementContent.append(developmentElement("p",l.disabled,"player-meta"));
    else if (!data.ownership_id) managementContent.append(developmentElement("p",l.noClub,"player-meta"));
    for (const [key, price] of Object.entries(data.prices)) {
      const owned = key === "rename" ? data.rename_available : Boolean(data.vip_until);
      const content = [developmentElement("p", key === "rename" ? l.renameInfo : l.vipInfo)];
      if (owned) content.push(developmentElement("p", key === "vip"
        ? `${l.vipUntil} ${trainingTime(data.vip_until,data.zone)}` : l.owned, "player-meta"));
      if (data.ownership_id && data.checkout_enabled && !owned) {
        content.push(asLink(l.buy, () => managementDialog(data,{
          title:product(key), rows:[[l.price,amount(price)]], confirm:l.openInvoice,
          kind:"stars.order", params:{product:key}, done:checkoutResult,
        })));
      }
      managementContent.append(financeSection(`${product(key)} · ${amount(price)}`,content,true));
    }
  }
  const payments = data.payments.map((payment) => {
    const status = payment.refunded_at ? "refunded" : payment.status;
    const rows = [[l.state,l.status[status]],[l.date,trainingTime(payment.received_at,data.zone)],[l.reference,payment.id]];
    if (payment.refunded_at) rows.push([l.status.refunded,trainingTime(payment.refunded_at,data.zone)]);
    if (payment.support) {
      rows.push([l.support,payment.support.status === "approved" ? l.refundApproved : l.status[payment.support.status]]);
      if (payment.support.question) rows.push([l.question,payment.support.question]);
    }
    const details = [reportDetails(rows)];
    if (!payment.refunded_at && !payment.support) {
      details.push(data.support_enabled ? asLink(l.ask, () => starsSupport(data,payment,false))
        : developmentElement("p",l.supportDisabled,"player-meta"));
    } else if (payment.support?.status === "info") {
      details.push(asLink(l.answer, () => starsSupport(data,payment,true)));
    }
    return financeSection(`${product(payment.product)} · ${amount(payment.amount)}`, details, true);
  });
  const orders = data.orders.map((order) => reportDetails([
    [l.order,`${product(order.product)} · ${amount(order.amount)}`],
    [l.state,l.status[order.status]],[l.date,trainingTime(order.created_at,data.zone)],
    [l.reference,order.id],
    ...(["created","approved"].includes(order.status) ? [[l.expires,trainingTime(order.expires_at,data.zone)]] : []),
  ]));
  if (payments.length) managementContent.append(financeSection(l.payments,payments,true));
  if (orders.length) managementContent.append(financeSection(l.orders,orders,true));
  if (!payments.length && !orders.length) managementContent.append(developmentElement("p",navMessages[locale].empty));
  managementContent.append(marketPages(target,data));
}

function loadSettings(destination, note = "", observe) {
  const target = validSettingsRoute(destination);
  const query = target.page ? `?page=${target.page}` : "";
  const title = sectionTitle(target.view, locale);
  return request(`/api/v1/game/${target.view}${query}`, (data) => {
    managementFrame(target,title,note);
    if (target.view === "settings") renderSettings(data);
    else if (target.view === "country") renderCountry(data);
    else if (target.view === "rename") renderRename(data);
    else renderStars(target,data);
    observe?.(data);
  }, undefined, () => managementFrame(target,title,navMessages[locale].error));
}
