// Сообщения резиденту в бот о списаниях: напоминание, списание прошло, списание не прошло. То же самое уходит и письмом
// (lib/subscriptionMail.js). Только тексты и кнопки; отправка и отметки «уже напоминали» — в server/index.js.

import { preciseMoscowTime, graceDays } from './subscriptionAccess.js'
import { chargeFailureExplanation } from './prodamusTiming.js'
const MSK = 'Europe/Moscow'
const day = (ts) => new Intl.DateTimeFormat('ru-RU', { timeZone: MSK, day: 'numeric', month: 'long' }).format(new Date(ts))
const rub = (n) => `${Math.round(n).toLocaleString('ru-RU')} ₽`

export const CABINET_KEYBOARD = [[{ text: '💼 Личный кабинет', callback_data: 'r:menu' }], [{ text: 'Главное меню', callback_data: 'u:menu' }]]

/** Напоминание о списании за days дней (2 или 1). */
export function chargeReminderText(join, days, amount) {
  const when = days === 1 ? 'Завтра' : `Через ${days} ${days < 5 ? 'дня' : 'дней'}`
  const date = join?.nextPaymentAt ? ` (${day(join.nextPaymentAt)})` : ''
  return ['Привет! 👋', `${when}${date} произойдёт списание за подписку${amount ? `: ${rub(amount)}` : ''}.`, '', 'Спасибо, что остаёшься с нами! 🧡', 'Если планы изменились, отключить автопродление можно в личном кабинете.'].join('\n')
}

export function chargeDoneText(amount, nextPaymentAt) {
  return ['Оплата подтверждена Prodamus ✅', amount ? `Оплачено: ${rub(amount)} за подписку на сообщество.` : 'Подписка на сообщество продлена.', nextPaymentAt ? `Подписка продлена до: ${preciseMoscowTime(nextPaymentAt)}.` : 'Дата окончания требует проверки: напиши в поддержку.', nextPaymentAt ? 'Следующее автосписание ожидается в указанное время. Деньги списывает Prodamus.' : null, '', 'Спасибо, что ты с нами! 💗'].filter((l) => l !== null).join('\n')
}

export function chargeFailedText(amount, chargeAt, graceUntil, category) {
  return [
    'Привет! Не получилось списать оплату за подписку на сообщество' + (amount ? ` (${rub(amount)}, ${day(chargeAt)})` : '') + '.',
    '',
    chargeFailureExplanation(category) + ' Повторные попытки идут по графику Prodamus.',
    chargeAt ? `Дополнительное время на оплату: до ${preciseMoscowTime(graceUntil ?? (Number(chargeAt) + graceDays() * 86400000))}. Доступ сохранится до этого срока. Закреплённая цена не пропадает после закрытия доступа.` : 'Дата оплаты требует проверки в поддержке; автоматически закрывать доступ по неизвестной дате нельзя.',
    '',
    'Если нужна другая карта, нажми «Оплатить с другой карты». Старая подписка перестанет продлеваться, а уже оплаченный срок сохранится. Новая оплата проходит на странице Prodamus.',
  ].join('\n')
}

export const CHARGE_FAILED_KEYBOARD = [[{ text: '💳 Оплатить с другой карты', callback_data: 'r:card' }], [{ text: '💬 Поддержка', callback_data: 'u:support' }], [{ text: '💼 Личный кабинет', callback_data: 'r:menu' }]]
