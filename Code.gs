/**
 * RUAH 高中物理及地球科學 - Google Apps Script 雲端後端 API
 * 功能：課程資料庫同步、訪客計數器（支援歸零與設定）、學生留言板（強制姓名 + 防攻擊機制）、教師密碼驗證
 */

// ★ 請務必在部署前修改為您自己的教師密碼！
const TEACHER_PASSWORD = 'ruah2026';

// 全站每分鐘最大允許留言總數（防大量洗版攻擊）
const MAX_MESSAGES_PER_MINUTE = 15;

// 工作表名稱定義
const SHEET_CONFIG = 'Config';
const SHEET_COURSE = 'CourseData';
const SHEET_MESSAGES = 'Messages';

/**
 * 處理 GET 請求（讀取資料、紀錄訪客）
 */
function doGet(e) {
  try {
    const params = (e && e.parameter) ? e.parameter : {};
    const action = params.action || 'getAll';

    if (action === 'getAll') {
      const trackVisit = params.trackVisit === '1';
      const isTeacher = params.token && params.token === TEACHER_PASSWORD;

      let visitorCount = getConfigValue_('visitor_count', 0);
      if (trackVisit) {
        visitorCount = incrementVisitor_();
      }

      const courseData = readCourseData_();
      const settings = {
        guestbookEnabled: String(getConfigValue_('guestbook_enabled', 'true')) === 'true',
        requireApproval: String(getConfigValue_('require_approval', 'false')) === 'true'
      };
      const messages = readMessages_(isTeacher);

      return jsonResponse_({
        ok: true,
        visitorCount: Number(visitorCount),
        courseData: courseData,
        settings: settings,
        messages: messages
      });
    }

    return jsonResponse_({ ok: false, error: '未知的 GET 請求動作' });
  } catch (err) {
    return jsonResponse_({ ok: false, error: err.message });
  }
}

/**
 * 處理 POST 請求（密碼驗證、留言、教師增刪改、訪客歸零、防禦開關）
 */
function doPost(e) {
  const lock = LockService.getScriptLock();
  try {
    lock.waitLock(10000); // 最多等待 10 秒，避免併發寫入衝突

    const raw = (e && e.postData && e.postData.contents) ? e.postData.contents : '{}';
    const body = JSON.parse(raw);
    const action = body.action;

    // 1. 教師密碼驗證
    if (action === 'verifyPassword') {
      const valid = (body.password === TEACHER_PASSWORD);
      return jsonResponse_({ ok: valid, error: valid ? '' : '密碼錯誤，請重新輸入' });
    }

    // 2. 學生送出留言（無須密碼，但內建多重防攻擊檢核）
    if (action === 'addMessage') {
      return handleAddMessage_(body);
    }

    // --- 以下所有動作皆需驗證教師密碼 ---
    if (body.token !== TEACHER_PASSWORD) {
      return jsonResponse_({ ok: false, error: '未授權的存取（教師驗證失敗）' });
    }

    // 3. 儲存完整課程/公告/資源資料
    if (action === 'saveData') {
      if (!body.courseData) return jsonResponse_({ ok: false, error: '缺少課程資料' });
      saveCourseData_(body.courseData);
      return jsonResponse_({ ok: true, message: '課程資料已同步至雲端' });
    }

    // 4. 設定或歸零訪客計數器
    if (action === 'setVisitor') {
      const count = parseInt(body.count, 10);
      if (isNaN(count) || count < 0) {
        return jsonResponse_({ ok: false, error: '訪客人數必須為大於或等於 0 的整數' });
      }
      setConfigValue_('visitor_count', count);
      return jsonResponse_({ ok: true, visitorCount: count });
    }

    // 5. 教師回覆留言
    if (action === 'replyMessage') {
      return handleReplyMessage_(body.id, body.reply || '');
    }

    // 6. 教師核准/隱藏留言
    if (action === 'toggleApprove') {
      return handleToggleApprove_(body.id, Boolean(body.approved));
    }

    // 7. 教師刪除單筆留言
    if (action === 'deleteMessage') {
      return handleDeleteMessage_(body.id);
    }

    // 8. 教師一鍵清除所有待審核留言（遭攻擊時快速清理）
    if (action === 'clearUnapproved') {
      return handleClearUnapproved_();
    }

    // 9. 更新留言板安全開關（暫停留言 / 先審後發）
    if (action === 'updateSettings') {
      if (typeof body.guestbookEnabled === 'boolean') {
        setConfigValue_('guestbook_enabled', String(body.guestbookEnabled));
      }
      if (typeof body.requireApproval === 'boolean') {
        setConfigValue_('require_approval', String(body.requireApproval));
      }
      return jsonResponse_({ ok: true });
    }

    return jsonResponse_({ ok: false, error: '未知的 POST 動作' });
  } catch (err) {
    return jsonResponse_({ ok: false, error: err.message });
  } finally {
    lock.releaseLock();
  }
}

/* ============================================================================
 * 留言板與防攻擊核心邏輯
 * ============================================================================ */

function handleAddMessage_(body) {
  // 防線 1：蜜罐欄位檢查（若機器人誤填隱藏欄位，直接阻擋）
  if (body.honeypot && String(body.honeypot).trim() !== '') {
    return jsonResponse_({ ok: false, error: '系統偵測到異常請求' });
  }

  // 防線 2：檢查留言板是否開放
  const enabled = String(getConfigValue_('guestbook_enabled', 'true')) === 'true';
  if (!enabled) {
    return jsonResponse_({ ok: false, error: '留言板目前暫停開放，請稍後再試。' });
  }

  // 防線 3：強制檢查姓名/暱稱與留言內容
  const name = String(body.name || '').trim();
  const content = String(body.content || '').trim();

  if (name.length < 1 || name.length > 20) {
    return jsonResponse_({ ok: false, error: '請填寫姓名或暱稱（1～20 字）' });
  }
  if (content.length < 2 || content.length > 500) {
    return jsonResponse_({ ok: false, error: '留言內容需介於 2～500 字之間' });
  }

  // 防線 4：後端全域頻率限制（Rate Limiting，每分鐘上限）
  const cache = CacheService.getScriptCache();
  const minuteBucket = 'msg_rate_' + Math.floor(Date.now() / 60000);
  const currentRate = parseInt(cache.get(minuteBucket) || '0', 10);
  if (currentRate >= MAX_MESSAGES_PER_MINUTE) {
    return jsonResponse_({ ok: false, error: '目前留言人數過多，請於 1 分鐘後再試。' });
  }

  // 防線 5：重複內容過濾（檢查最近 5 則留言是否完全相同）
  const sheet = getOrCreateSheet_(SHEET_MESSAGES, ['id', 'name', 'content', 'createdAt', 'reply', 'repliedAt', 'approved']);
  const lastRow = sheet.getLastRow();
  if (lastRow > 1) {
    const startRow = Math.max(2, lastRow - 4);
    const recentValues = sheet.getRange(startRow, 1, lastRow - startRow + 1, 3).getValues();
    for (let i = 0; i < recentValues.length; i++) {
      if (String(recentValues[i][2]).trim() === content) {
        return jsonResponse_({ ok: false, error: '請勿重複發送相同的留言內容。' });
      }
    }
  }

  // 寫入留言
  const requireApproval = String(getConfigValue_('require_approval', 'false')) === 'true';
  const id = 'msg-' + Date.now() + '-' + Math.floor(Math.random() * 1000);
  const nowStr = Utilities.formatDate(new Date(), 'Asia/Taipei', 'yyyy-MM-dd HH:mm');
  const approved = !requireApproval;

  sheet.appendRow([id, name, content, nowStr, '', '', approved]);
  cache.put(minuteBucket, String(currentRate + 1), 120);

  return jsonResponse_({
    ok: true,
    requireApproval: requireApproval,
    message: requireApproval ? '留言已送出，待老師審核通過後即會公開顯示。' : '留言已成功發佈！'
  });
}

function readMessages_(includeUnapproved) {
  const sheet = getOrCreateSheet_(SHEET_MESSAGES, ['id', 'name', 'content', 'createdAt', 'reply', 'repliedAt', 'approved']);
  const lastRow = sheet.getLastRow();
  if (lastRow <= 1) return [];

  const values = sheet.getRange(2, 1, lastRow - 1, 7).getValues();
  const list = [];
  for (let i = values.length - 1; i >= 0; i--) {
    const row = values[i];
    const approved = (row[6] === true || String(row[6]).toLowerCase() === 'true');
    if (!includeUnapproved && !approved) continue;
    list.push({
      id: String(row[0]),
      name: String(row[1]),
      content: String(row[2]),
      createdAt: String(row[3]),
      reply: String(row[4] || ''),
      repliedAt: String(row[5] || ''),
      approved: approved
    });
  }
  return list;
}

function handleReplyMessage_(id, replyText) {
  const sheet = getOrCreateSheet_(SHEET_MESSAGES, ['id', 'name', 'content', 'createdAt', 'reply', 'repliedAt', 'approved']);
  const lastRow = sheet.getLastRow();
  if (lastRow <= 1) return jsonResponse_({ ok: false, error: '找不到該則留言' });

  const ids = sheet.getRange(2, 1, lastRow - 1, 1).getValues();
  for (let i = 0; i < ids.length; i++) {
    if (String(ids[i][0]) === String(id)) {
      const rowNum = i + 2;
      const nowStr = replyText.trim() ? Utilities.formatDate(new Date(), 'Asia/Taipei', 'yyyy-MM-dd HH:mm') : '';
      sheet.getRange(rowNum, 5).setValue(replyText.trim());
      sheet.getRange(rowNum, 6).setValue(nowStr);
      // 老師回覆後自動視為核准公開
      if (replyText.trim()) sheet.getRange(rowNum, 7).setValue(true);
      return jsonResponse_({ ok: true });
    }
  }
  return jsonResponse_({ ok: false, error: '找不到該則留言' });
}

function handleToggleApprove_(id, approved) {
  const sheet = getOrCreateSheet_(SHEET_MESSAGES, ['id', 'name', 'content', 'createdAt', 'reply', 'repliedAt', 'approved']);
  const lastRow = sheet.getLastRow();
  if (lastRow <= 1) return jsonResponse_({ ok: false, error: '找不到該則留言' });

  const ids = sheet.getRange(2, 1, lastRow - 1, 1).getValues();
  for (let i = 0; i < ids.length; i++) {
    if (String(ids[i][0]) === String(id)) {
      sheet.getRange(i + 2, 7).setValue(approved);
      return jsonResponse_({ ok: true });
    }
  }
  return jsonResponse_({ ok: false, error: '找不到該則留言' });
}

function handleDeleteMessage_(id) {
  const sheet = getOrCreateSheet_(SHEET_MESSAGES, ['id', 'name', 'content', 'createdAt', 'reply', 'repliedAt', 'approved']);
  const lastRow = sheet.getLastRow();
  if (lastRow <= 1) return jsonResponse_({ ok: false, error: '找不到該則留言' });

  const ids = sheet.getRange(2, 1, lastRow - 1, 1).getValues();
  for (let i = 0; i < ids.length; i++) {
    if (String(ids[i][0]) === String(id)) {
      sheet.deleteRow(i + 2);
      return jsonResponse_({ ok: true });
    }
  }
  return jsonResponse_({ ok: false, error: '找不到該則留言' });
}

function handleClearUnapproved_() {
  const sheet = getOrCreateSheet_(SHEET_MESSAGES, ['id', 'name', 'content', 'createdAt', 'reply', 'repliedAt', 'approved']);
  const lastRow = sheet.getLastRow();
  if (lastRow <= 1) return jsonResponse_({ ok: true, deleted: 0 });

  const values = sheet.getRange(2, 7, lastRow - 1, 1).getValues();
  let deleted = 0;
  for (let i = values.length - 1; i >= 0; i--) {
    const approved = (values[i][0] === true || String(values[i][0]).toLowerCase() === 'true');
    if (!approved) {
      sheet.deleteRow(i + 2);
      deleted++;
    }
  }
  return jsonResponse_({ ok: true, deleted: deleted });
}

/* ============================================================================
 * 課程 JSON 與設定值讀寫（自動分塊避免超過單一儲存格 50,000 字元上限）
 * ============================================================================ */

function readCourseData_() {
  const sheet = getOrCreateSheet_(SHEET_COURSE, ['chunkIndex', 'jsonChunk']);
  const lastRow = sheet.getLastRow();
  if (lastRow <= 1) return null;

  const chunks = sheet.getRange(2, 2, lastRow - 1, 1).getValues().map(r => r[0]).join('');
  if (!chunks) return null;
  try {
    return JSON.parse(chunks);
  } catch (e) {
    return null;
  }
}

function saveCourseData_(courseObj) {
  const sheet = getOrCreateSheet_(SHEET_COURSE, ['chunkIndex', 'jsonChunk']);
  const str = JSON.stringify(courseObj);
  const CHUNK_SIZE = 40000;
  const rows = [];
  for (let i = 0; i < str.length; i += CHUNK_SIZE) {
    rows.push([rows.length + 1, str.slice(i, i + CHUNK_SIZE)]);
  }
  sheet.clearContents();
  sheet.appendRow(['chunkIndex', 'jsonChunk']);
  if (rows.length > 0) {
    sheet.getRange(2, 1, rows.length, 2).setValues(rows);
  }
}

function incrementVisitor_() {
  const lock = LockService.getScriptLock();
  lock.waitLock(5000);
  try {
    const current = parseInt(getConfigValue_('visitor_count', 0), 10) || 0;
    const next = current + 1;
    setConfigValue_('visitor_count', next);
    return next;
  } finally {
    lock.releaseLock();
  }
}

function getConfigValue_(key, defaultValue) {
  const sheet = getOrCreateSheet_(SHEET_CONFIG, ['key', 'value']);
  const lastRow = sheet.getLastRow();
  if (lastRow > 1) {
    const data = sheet.getRange(2, 1, lastRow - 1, 2).getValues();
    for (let i = 0; i < data.length; i++) {
      if (String(data[i][0]) === key) {
        return data[i][1];
      }
    }
  }
  sheet.appendRow([key, defaultValue]);
  return defaultValue;
}

function setConfigValue_(key, value) {
  const sheet = getOrCreateSheet_(SHEET_CONFIG, ['key', 'value']);
  const lastRow = sheet.getLastRow();
  if (lastRow > 1) {
    const data = sheet.getRange(2, 1, lastRow - 1, 1).getValues();
    for (let i = 0; i < data.length; i++) {
      if (String(data[i][0]) === key) {
        sheet.getRange(i + 2, 2).setValue(value);
        return;
      }
    }
  }
  sheet.appendRow([key, value]);
}

function getOrCreateSheet_(name, headers) {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  let sheet = ss.getSheetByName(name);
  if (!sheet) {
    sheet = ss.insertSheet(name);
    sheet.appendRow(headers);
    sheet.getRange(1, 1, 1, headers.length).setFontWeight('bold');
  }
  return sheet;
}

function jsonResponse_(obj) {
  return ContentService
    .createTextOutput(JSON.stringify(obj))
    .setMimeType(ContentService.MimeType.JSON);
}
