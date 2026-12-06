import type { Db, EditableField } from "@/lib/cert/store";
import { clearDraft, getDraft, setDraft } from "@/lib/cert/store";

/**
 * Где человек сейчас в диалоге с ботом. Хранится в базе (таблица drafts),
 * а не в памяти: перезапуск бота при деплое не теряет недописанный
 * сертификат.
 */

export type WizardStep =
  | "design"
  | "amount"
  | "amountCustom"
  | "showAmount"
  | "recipient"
  | "sender"
  | "wish"
  | "buyer"
  | "when"
  | "whenCustom"
  | "preview";

export type WizardData = {
  design?: string;
  nominal?: number;
  showAmount?: boolean;
  /** null — сознательно пропущено. */
  recipient?: string | null;
  sender?: string | null;
  wish?: string | null;
  buyer?: string;
  /** ISO-момент доставки; null — сразу. */
  deliverAt?: string | null;
};

export type State =
  | {
      kind: "wizard";
      step: WizardStep;
      data: WizardData;
      /** Правка поля из превью: после ввода — обратно к превью. */
      back?: boolean;
      /** Сообщение с кнопками текущего шага — снимем кнопки при переходе. */
      promptId?: number;
    }
  | {
      kind: "redeem";
      certId: number;
      step: "amount" | "note" | "confirm";
      amount?: number;
      note?: string | null;
      promptId?: number;
    }
  | { kind: "edit"; certId: number; field: EditableField; promptId?: number }
  | { kind: "cancel"; certId: number; promptId?: number };

export const getState = (db: Db, userId: number) => getDraft<State>(db, userId);
export const setState = (db: Db, userId: number, state: State) =>
  setDraft(db, userId, state);
export const clearState = (db: Db, userId: number) => clearDraft(db, userId);
