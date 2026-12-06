import { daysBetween, formatMoment, mskDate } from "./dates";
import { designOrDefault } from "./designs";
import { historyLine } from "./messages";
import {
  STATUS_LABEL,
  type Certificate,
  type Operation,
  type Status,
} from "./store";

/**
 * Сертификат для мини-приложения: всё, что нужно экрану, уже посчитано и
 * отформатировано на сервере — клиенту не нужны даты по Москве и статусы.
 */
export type CertDto = {
  id: number;
  code: string;
  status: Status;
  statusLabel: string;
  design: string;
  designName: string;
  nominal: number;
  balance: number;
  showAmount: boolean;
  recipient: string | null;
  sender: string | null;
  wish: string | null;
  buyer: string | null;
  issued: string;
  expiresOn: string;
  daysLeft: number;
  delivery: string | null;
  pending: boolean;
  cancelReason: string | null;
  imageUrl: string;
  pageUrl: string;
};

export type OpDto = {
  id: number;
  kind: Operation["kind"];
  line: string;
  canReverse: boolean;
};

export function toDto(c: Certificate, now = new Date()): CertDto {
  return {
    id: c.id,
    code: c.code,
    status: c.status,
    statusLabel: STATUS_LABEL[c.status],
    design: c.design,
    designName: designOrDefault(c.design).name,
    nominal: c.nominal,
    balance: c.balance,
    showAmount: c.showAmount,
    recipient: c.recipient,
    sender: c.sender,
    wish: c.wish,
    buyer: c.buyer,
    issued: formatMoment(c.issuedAt),
    expiresOn: c.expiresOn,
    daysLeft: daysBetween(mskDate(now), c.expiresOn),
    delivery: c.deliverAt ? formatMoment(c.deliverAt) : null,
    pending: Boolean(c.deliverAt && !c.deliveredAt && !c.cancelledAt),
    cancelReason: c.cancelReason,
    imageUrl: `/c/${c.token}/image?v=${c.version}`,
    pageUrl: `/c/${c.token}`,
  };
}

/** HTML-разметка истории — для экрана она лишняя: снимаем теги. */
export function toOpDto(op: Operation, certCancelled: boolean): OpDto {
  return {
    id: op.id,
    kind: op.kind,
    line: historyLine(op)
      .replace(/<[^>]+>/g, "")
      .replace(/&lt;/g, "<")
      .replace(/&gt;/g, ">")
      .replace(/&amp;/g, "&"),
    canReverse: op.kind === "redeem" && !op.reversed && !certCancelled,
  };
}
