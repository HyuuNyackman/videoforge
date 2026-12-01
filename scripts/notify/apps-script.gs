/**
 * 失敗の通知を受けて、持ち主の Gmail にメールを送る Webhook (Google Apps Script の Web アプリ)。
 *
 * スクリプトのプロパティ:
 *   NOTIFY_TOKEN  合言葉。本文の token と合うときだけ送る
 *   NOTIFY_TO     送り先のメールアドレス
 * 宛先と合言葉はコードに書かない。デプロイの手順は README にある。
 */

/** 長さに関わらず、同じ時間で比べる (合言葉の推測を難しくする) */
function safeEqual_(a, b) {
  var x = String(a);
  var y = String(b);
  var diff = x.length ^ y.length;
  var n = Math.max(x.length, y.length);
  for (var i = 0; i < n; i++) {
    diff |= (x.charCodeAt(i) || 0) ^ (y.charCodeAt(i) || 0);
  }
  return diff === 0;
}

function reply_(ok, error) {
  var body = ok ? { ok: true } : { ok: false, error: error };
  return ContentService.createTextOutput(JSON.stringify(body)).setMimeType(
    ContentService.MimeType.JSON,
  );
}

function oneLine_(value, max) {
  return String(value === undefined || value === null ? "" : value)
    .replace(/[\r\n]+/g, " ")
    .slice(0, max);
}

function doPost(e) {
  var props = PropertiesService.getScriptProperties();
  var token = props.getProperty("NOTIFY_TOKEN");
  var to = props.getProperty("NOTIFY_TO");
  if (!token || !to) return reply_(false, "not configured");

  var data;
  try {
    data = JSON.parse(e.postData.contents);
  } catch (err) {
    return reply_(false, "bad request");
  }
  if (!data || typeof data.token !== "string" || !safeEqual_(data.token, token)) {
    return reply_(false, "unauthorized");
  }

  var subject =
    "[videoforge] " + oneLine_(data.workflow, 60) + " の失敗 (" + oneLine_(data.date, 10) + ")";
  var message = String(data.message === undefined ? "" : data.message).slice(0, 4000);
  MailApp.sendEmail(to, subject, message);
  return reply_(true);
}
