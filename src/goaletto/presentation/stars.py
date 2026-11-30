"""Invoice text shared by chat and Mini App."""

from goaletto.presentation.i18n import tr


def invoice_copy(product: str) -> tuple[str, str]:
    if product == "rename":
        return (
            tr("Переименование клуба"),
            tr("Одно переименование клуба в межсезонье. В запасе может быть только одно."),
        )
    if product == "vip":
        return (
            tr("👑 VIP статус"),
            tr(
                "Видимый другим статус клуба и способ поддержать проект. "
                "В межсезонье позволяет переименовать клуб. Срок — один календарный месяц."
            ),
        )
    raise ValueError("Unknown invoice product")
