import type { Metadata, Viewport } from "next";
import { CertAdmin } from "./CertAdmin";

/**
 * «Таблица» — мини-приложение Telegram для Лины: все сертификаты, поиск,
 * фильтры, карточка с историей и действиями. Открывается кнопкой «Таблица»
 * в чате с ботом; вне Telegram показывает только подсказку — данные отдаёт
 * /api/cert-admin, и только по подписи Telegram.
 */

export const metadata: Metadata = {
  title: "Сертификаты — таблица",
  robots: { index: false, follow: false },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  maximumScale: 1,
};

export default function CertAdminPage() {
  return <CertAdmin />;
}
