import { NOTIFICATION_TYPE_LABELS_AR, type NotificationType } from '@qms/shared';

function escapeHtml(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

export interface ArabicNotificationEmailParams {
  recipientNameAr: string;
  type: NotificationType;
  titleAr: string;
  bodyAr: string;
  actionUrl: string;
}

export function renderArabicNotificationEmail(
  params: ArabicNotificationEmailParams,
): { subject: string; html: string; text: string } {
  const categoryLabel = NOTIFICATION_TYPE_LABELS_AR[params.type];
  const safeRecipient = escapeHtml(params.recipientNameAr);
  const safeTitle = escapeHtml(params.titleAr);
  const safeBody = escapeHtml(params.bodyAr);
  const safeCategory = escapeHtml(categoryLabel);
  const safeActionUrl = escapeHtml(params.actionUrl);

  const subject = `[نظام إدارة الجودة] ${params.titleAr}`;

  const text = [
    `جامعة المنصورة الأهلية — نظام إدارة التواصل والجودة والاعتماد الأكاديمي`,
    `تحية طيبة، ${params.recipientNameAr}`,
    ``,
    `${categoryLabel}: ${params.titleAr}`,
    params.bodyAr,
    ``,
    `رابط المتابعة المباشر: ${params.actionUrl}`,
  ].join('\n');

  const html = `<!DOCTYPE html>
<html lang="ar" dir="rtl">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${safeTitle}</title>
</head>
<body style="margin:0;padding:0;background-color:#f4f6f9;font-family:'Cairo','Segoe UI',Tahoma,Arial,sans-serif;color:#0c2236;direction:rtl;">
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background-color:#f4f6f9;padding:24px 12px;">
    <tr>
      <td align="center">
        <table role="presentation" width="600" cellspacing="0" cellpadding="0" style="max-width:600px;width:100%;background-color:#ffffff;border:1px solid #e2e8f0;border-radius:14px;overflow:hidden;">
          <tr>
            <td style="background-color:#122f4a;padding:20px 24px;border-bottom:3px solid #c9a227;">
              <div style="font-size:13px;font-weight:600;color:#e6c65c;margin-bottom:4px;">جامعة المنصورة الأهلية</div>
              <div style="font-size:18px;font-weight:700;color:#ffffff;">نظام إدارة التواصل والجودة والاعتماد الأكاديمي</div>
            </td>
          </tr>
          <tr>
            <td style="padding:24px;text-align:right;line-height:1.75;">
              <div style="display:inline-block;padding:4px 12px;border-radius:9999px;background-color:#fcf6e3;border:1px solid #e6c65c;color:#78350f;font-size:12px;font-weight:700;margin-bottom:14px;">
                ${safeCategory}
              </div>
              <p style="margin:0 0 12px 0;font-size:15px;color:#475569;">
                تحية طيبة، <strong style="color:#0c2236;">${safeRecipient}</strong>
              </p>
              <h1 style="margin:0 0 10px 0;font-size:18px;font-weight:700;color:#122f4a;">
                ${safeTitle}
              </h1>
              <p style="margin:0 0 22px 0;font-size:15px;color:#0c2236;background-color:#f8fafc;border:1px solid #e2e8f0;border-right:3px solid #c9a227;border-radius:8px;padding:14px 16px;">
                ${safeBody}
              </p>
              <table role="presentation" cellspacing="0" cellpadding="0">
                <tr>
                  <td style="border-radius:10px;background-color:#122f4a;">
                    <a href="${safeActionUrl}" style="display:inline-block;padding:11px 22px;color:#ffffff;text-decoration:none;font-size:14px;font-weight:700;">
                      الانتقال إلى المنصة للمتابعة
                    </a>
                  </td>
                </tr>
              </table>
            </td>
          </tr>
          <tr>
            <td style="background-color:#f8fafc;border-top:1px solid #e2e8f0;padding:14px 24px;font-size:12px;color:#64748b;text-align:right;">
              هذه رسالة إشعار آلية صادرة عن مركز ضمان الجودة والاعتماد الأكاديمي — يرجى عدم الرد على هذا البريد.
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;

  return { subject, html, text };
}
