function doGet(e) {
  var page = e.parameter.page || 'Index';
  try {
    var template = HtmlService.createTemplateFromFile(page);
    template.appUrl = ScriptApp.getService().getUrl();
    return template.evaluate()
      .setTitle('Sovannaphumi Portal')
      .addMetaTag('viewport', 'width=device-width, initial-scale=1')
      .setXFrameOptionsMode(HtmlService.XFrameOptionsMode.ALLOWALL);
  } catch (error) {
    var template = HtmlService.createTemplateFromFile('Index');
    template.appUrl = ScriptApp.getService().getUrl();
    return template.evaluate().setTitle('Sovannaphumi Portal');
  }
}

function include(filename) {
  return HtmlService.createHtmlOutputFromFile(filename).getContent();
}

// Map departments to their specific Google Drive Folder IDs
const FOLDER_MAP = {
  'Finance': '1MVDlB5a0Fc_0JbkS4y0-s4pDqY8znuey',
  'HR': '1TrFTmXDv738NK6rUN9Q2Yo0tNGGt2VkL',
  'Admin & Facility': '1frcNhcoFBOuz1lRkDqO_E-YxFXVggmME',
  'KGE': '126fAH9L1iZ8EKhnf8TYvEBFkQ6cfe6x3',
  'GEP': '1ECj79xQ8-_aCXlZBmMl8UXcFb5Wh-W4U',
  'ICT': '1lWTERPDn2tMOGmGqMH3H-9xXo-bi4pPB',
  'Marketing': '1CPnCPCbUrlXnOh1QCWx1QlXEv-9zIUna'
};

// Department Prefix Mapping for DID
const DEPT_PREFIX = {
  'Finance': 'FIN-',
  'HR': 'HR-',
  'Admin & Facility': 'A&F-',
  'KGE': 'KGE-',
  'GEP': 'GEP-',
  'ICT': 'ICT-',
  'Marketing': 'MKT-'
};

// Define Google Sheet ID for Database
const SHEET_ID = '1_NmRGbV5A1r-CGeYfIOzHESV49RzIlaed-QCmuCFinM';

// Define Admin emails who have Upload/Edit/Delete permissions
const ADMIN_EMAILS = [
  'roeungsamphors007@gmail.com',
  'director@yourdomain.com'
];

// Custom Admin Password for the "Log In" button
const ADMIN_PASSWORD = 'admin'; // អ្នកអាចប្តូរលេខសម្ងាត់នៅទីនេះបាន

function getStoredAdminPassword() {
  const propPass = PropertiesService.getScriptProperties().getProperty('ADMIN_PASSWORD');
  return propPass ? propPass : ADMIN_PASSWORD;
}

function verifyPassword(pass) {
  const cache = CacheService.getScriptCache();
  const lockUntil = Number(cache.get('login_lock_until') || 0);
  const now = Date.now();
  if (lockUntil > now) {
    const mins = Math.ceil((lockUntil - now) / 60000);
    return { ok: false, locked: true, minutesLeft: mins, message: 'ប្រព័ន្ធត្រូវបានចាក់សោបណ្តោះអាសន្ន។ សូមរង់ចាំ ' + mins + ' នាទីទៀត!' };
  }

  if (pass === getStoredAdminPassword()) {
    cache.remove('login_fail_count');
    cache.remove('login_lock_until');
    sendTelegramAlert('🔐 <b>Admin Login ជោគជ័យ</b>\nមានការចូលប្រើប្រាស់ប្រព័ន្ធឯកសារចេញ-ចូល។');
    return { ok: true };
  }

  const fails = Number(cache.get('login_fail_count') || 0) + 1;
  cache.put('login_fail_count', String(fails), 900);
  if (fails >= 5) {
    cache.put('login_lock_until', String(now + 15 * 60 * 1000), 900);
    sendTelegramAlert('🚨 <b>ព្រមានសុវត្ថិភាព!</b>\nមានអ្នកព្យាយាមវាយលេខសម្ងាត់ Admin ខុស ៥ ដងជាប់គ្នា! ប្រព័ន្ធត្រូវបានចាក់សោ ១៥ នាទី។');
    return { ok: false, locked: true, minutesLeft: 15, message: 'វាយខុស ៥ ដង! ប្រព័ន្ធត្រូវបានចាក់សោ ១៥ នាទី។' };
  }
  return { ok: false, locked: false, attemptsLeft: 5 - fails, message: 'លេខសម្ងាត់មិនត្រឹមត្រូវ! (នៅសល់ ' + (5 - fails) + ' ដង)' };
}

function changeAdminPassword(oldPass, newPass) {
  if (getUserRole(oldPass) !== 'Admin') {
    throw new Error('Permission denied.');
  }
  if (!newPass || String(newPass).trim().length < 6) {
    return { success: false, message: 'លេខសម្ងាត់ថ្មីត្រូវមានយ៉ាងតិច ៦ តួអក្សរ!' };
  }
  PropertiesService.getScriptProperties().setProperty('ADMIN_PASSWORD', String(newPass).trim());
  sendTelegramAlert('🔑 <b>លេខសម្ងាត់ Admin ត្រូវបានផ្លាស់ប្តូរ</b>ដោយជោគជ័យ។');
  return { success: true, message: 'បានប្តូរលេខសម្ងាត់ Admin ជោគជ័យ!' };
}

/**
 * Format Document ID based on Department Prefix
 */
function formatDID(rawId, dept) {
  let prefix = DEPT_PREFIX[dept] || '';
  let idStr = String(rawId).trim();
  
  // If user already typed the prefix, strip it temporarily
  if (prefix && idStr.toUpperCase().startsWith(prefix.toUpperCase())) {
     idStr = idStr.substring(prefix.length).trim();
  }
  
  // Pad with zeros if it's a number
  if (!isNaN(idStr) && idStr !== '') {
     idStr = idStr.padStart(3, '0');
  }
  
  return prefix + idStr;
}

function getUserRole(pass) {
  if (pass && pass === getStoredAdminPassword()) return 'Admin';
  
  const email = Session.getActiveUser().getEmail();
  if (email && ADMIN_EMAILS.indexOf(email) > -1) { 
    return 'Admin'; 
  }
  return 'User';
}

function processDocumentUpload(docData, pass) {
  const role = getUserRole(pass);
  if (role !== 'Admin') {
    throw new Error('Permission denied: Only Admins can upload or update documents.');
  }

  const folderId = FOLDER_MAP[docData.department];
  if (!folderId) {
    throw new Error('Upload failed: Folder for department "' + docData.department + '" not found.');
  }

  let fileUrl = "";
  let fileId = "";
  
  if (docData.base64Data) {
    const folder = DriveApp.getFolderById(folderId);
    
    // Split the base64 string to get the raw data
    const data = docData.base64Data.split(',')[1]; 
    const blob = Utilities.newBlob(Utilities.base64Decode(data), docData.mimeType, docData.fileName);
    
    // Create the file in the designated folder (keep Private — no public link)
    const file = folder.createFile(blob);
    fileUrl = file.getUrl();
    fileId = file.getId();
    try { file.setShareableByEditors(false); } catch (e) {}
  }

  try {
    const ss = SpreadsheetApp.openById(SHEET_ID);
    const sheet = ss.getSheetByName('Sheet1') || ss.getSheets()[0];
    const formattedId = formatDID(docData.id, docData.department);
    
    // Format: [DID, Name, Date, Type, Department, FileUrl, FileId, Status, ApprovedBy]
    const statusVal = docData.status || 'Pending';
    const approvedByVal = docData.approvedBy || '';
    sheet.appendRow([
      formattedId, 
      docData.name, 
      docData.date, 
      docData.type, 
      docData.department, 
      fileUrl, 
      fileId,
      statusVal,
      approvedByVal
    ]);
    sendTelegramAlert('📥 <b>ឯកសារថ្មី (New Document)</b>\n• DID: <code>' + formattedId + '</code>\n• ឈ្មោះ: ' + docData.name + '\n• ប្រភេទ: ' + docData.type + ' (' + docData.department + ')\n• ថ្ងៃខែ: ' + docData.date + '\n• ស្ថានភាព: ' + statusVal + (fileUrl ? '\n• ឯកសារ: ' + fileUrl : ''));
  } catch (err) {
    throw new Error('File saved to Drive, but failed to record in Google Sheet: ' + err.message);
  }

  return {
    success: true,
    fileUrl: fileUrl,
    fileId: fileId,
    message: 'Document successfully saved to the ' + docData.department + ' folder.'
  };
}

function updateDocument(docData, pass) {
  const role = getUserRole(pass);
  if (role !== 'Admin') {
    throw new Error('Permission denied: Only Admins can update documents.');
  }
  try {
    const ss = SpreadsheetApp.openById(SHEET_ID);
    const sheet = ss.getSheetByName('Sheet1') || ss.getSheets()[0];
    const data = sheet.getDataRange().getValues();
    const targetId = docData.originalId || docData.id;

    for (let i = 1; i < data.length; i++) {
      let currentId = data[i][0].toString();
      let formattedCurrentId = formatDID(currentId, data[i][4]);
      if (currentId === targetId || formattedCurrentId === targetId) {
        let fileUrl = data[i][5] ? data[i][5].toString() : '';
        let fileId = data[i][6] ? data[i][6].toString() : '';

        if (docData.base64Data) {
          const folderId = FOLDER_MAP[docData.department];
          if (!folderId) throw new Error('Folder not found for ' + docData.department);
          if (fileId) {
            try { DriveApp.getFileById(fileId).setTrashed(true); } catch (e) {}
          }
          const folder = DriveApp.getFolderById(folderId);
          const rawData = docData.base64Data.split(',')[1];
          const blob = Utilities.newBlob(Utilities.base64Decode(rawData), docData.mimeType, docData.fileName);
          const file = folder.createFile(blob);
          try { file.setShareableByEditors(false); } catch (e) {}
          fileUrl = file.getUrl();
          fileId = file.getId();
        }

        const formattedId = formatDID(docData.id, docData.department);
        const statusVal = docData.status || (data[i][7] ? data[i][7].toString() : 'Pending');
        const approvedByVal = (docData.approvedBy !== undefined) ? docData.approvedBy : (data[i][8] ? data[i][8].toString() : '');

        sheet.getRange(i + 1, 1, 1, 9).setValues([[
          formattedId,
          docData.name,
          docData.date,
          docData.type,
          docData.department,
          fileUrl,
          fileId,
          statusVal,
          approvedByVal
        ]]);

        sendTelegramAlert('✏️ <b>កែសម្រួលឯកសារ (Updated)</b>\n• DID: <code>' + formattedId + '</code>\n• ឈ្មោះ: ' + docData.name + '\n• ស្ថានភាព: ' + statusVal + (approvedByVal ? ' (' + approvedByVal + ')' : ''));
        return { success: true, message: 'Document updated successfully!' };
      }
    }
    return { success: false, message: 'Document not found.' };
  } catch (e) {
    return { success: false, message: 'Update failed: ' + e.message };
  }
}

function updateDocumentStatus(docId, status, approvedBy, pass) {
  const role = getUserRole(pass);
  if (role !== 'Admin') {
    throw new Error('Permission denied.');
  }
  try {
    const ss = SpreadsheetApp.openById(SHEET_ID);
    const sheet = ss.getSheetByName('Sheet1') || ss.getSheets()[0];
    const data = sheet.getDataRange().getValues();
    for (let i = 1; i < data.length; i++) {
      let currentId = data[i][0].toString();
      let formattedCurrentId = formatDID(currentId, data[i][4]);
      if (currentId === docId || formattedCurrentId === docId) {
        sheet.getRange(i + 1, 8, 1, 2).setValues([[status, approvedBy || '']]);
        sendTelegramAlert('✅ <b>បច្ចុប្បន្នភាពស្ថានភាពឯកសារ</b>\n• DID: <code>' + formattedCurrentId + '</code>\n• ឈ្មោះ: ' + data[i][1] + '\n• ស្ថានភាព: <b>' + status + '</b>' + (approvedBy ? '\n• អនុម័តដោយ: ' + approvedBy : ''));
        return { success: true, message: 'Status updated to ' + status };
      }
    }
    return { success: false, message: 'Document not found.' };
  } catch (e) {
    return { success: false, message: 'Error: ' + e.message };
  }
}

function bulkUpdateDocumentStatus(docIds, status, approvedBy, pass) {
  const role = getUserRole(pass);
  if (role !== 'Admin') {
    throw new Error('Permission denied.');
  }
  try {
    const ss = SpreadsheetApp.openById(SHEET_ID);
    const sheet = ss.getSheetByName('Sheet1') || ss.getSheets()[0];
    const data = sheet.getDataRange().getValues();
    const idSet = {};
    (docIds || []).forEach(function(id) { idSet[String(id)] = true; });
    let count = 0;

    for (let i = 1; i < data.length; i++) {
      let currentId = data[i][0].toString();
      let formattedCurrentId = formatDID(currentId, data[i][4]);
      if (idSet[currentId] || idSet[formattedCurrentId]) {
        sheet.getRange(i + 1, 8, 1, 2).setValues([[status, approvedBy || '']]);
        count++;
      }
    }
    if (count > 0) {
      sendTelegramAlert('✅ <b>បច្ចុប្បន្នភាពស្ថានភាពជាក្រុម</b>\n• ចំនួន: <b>' + count + '</b> ឯកសារ\n• ស្ថានភាព: <b>' + status + '</b>' + (approvedBy ? '\n• អនុម័តដោយ: ' + approvedBy : ''));
    }
    return { success: true, message: 'Updated ' + count + ' document(s) to ' + status + '.' };
  } catch (e) {
    return { success: false, message: 'Bulk status error: ' + e.message };
  }
}

function sendTelegramAlert(message) {
  try {
    const props = PropertiesService.getScriptProperties();
    const token = props.getProperty('TELEGRAM_BOT_TOKEN');
    const chatId = props.getProperty('TELEGRAM_CHAT_ID');
    if (!token || !chatId) return false;
    UrlFetchApp.fetch('https://api.telegram.org/bot' + token + '/sendMessage', {
      method: 'post',
      contentType: 'application/json',
      payload: JSON.stringify({
        chat_id: chatId,
        text: message,
        parse_mode: 'HTML',
        disable_web_page_preview: true
      }),
      muteHttpExceptions: true
    });
    return true;
  } catch (e) {
    return false;
  }
}

function getTelegramConfig(pass) {
  if (getUserRole(pass) !== 'Admin') return { configured: false };
  const props = PropertiesService.getScriptProperties();
  const token = props.getProperty('TELEGRAM_BOT_TOKEN') || '';
  const chatId = props.getProperty('TELEGRAM_CHAT_ID') || '';
  return {
    configured: !!(token && chatId),
    chatId: chatId,
    tokenMasked: token ? (token.slice(0, 6) + '••••••' + token.slice(-4)) : ''
  };
}

function saveTelegramConfig(botToken, chatId, sendTest, pass) {
  if (getUserRole(pass) !== 'Admin') throw new Error('Permission denied.');
  const props = PropertiesService.getScriptProperties();
  if (botToken && botToken.trim()) props.setProperty('TELEGRAM_BOT_TOKEN', botToken.trim());
  if (chatId !== undefined) props.setProperty('TELEGRAM_CHAT_ID', String(chatId).trim());
  if (sendTest) {
    const ok = sendTelegramAlert('🔔 <b>តេស្តការជូនដំណឹង Telegram</b>\nប្រព័ន្ធឯកសារចេញ-ចូល (Sovannaphumi School 25) ត្រូវបានភ្ជាប់ជោគជ័យ!');
    if (!ok) return { success: false, message: 'Saved, but test message failed. Check Bot Token & Chat ID.' };
  }
  return { success: true, message: 'Telegram settings saved!' };
}

function getDocuments(pass) {
  try {
    const isAdmin = getUserRole(pass) === 'Admin';
    const ss = SpreadsheetApp.openById(SHEET_ID);
    const sheet = ss.getSheetByName('Sheet1') || ss.getSheets()[0];
    const data = sheet.getDataRange().getValues();
    
    const documents = [];
    // Skip header row (index 0)
    for (let i = 1; i < data.length; i++) {
      let row = data[i];
      if (!row[0]) continue; // Skip empty rows
      // Format date robustly (DD-MMM-YYYY)
      let docDate = row[2];
      try {
        let dateObj = (docDate instanceof Date) ? docDate : new Date(docDate);
        if (!isNaN(dateObj.getTime())) {
          docDate = Utilities.formatDate(dateObj, Session.getScriptTimeZone(), "dd-MMM-yyyy");
        } else {
          docDate = docDate.toString();
        }
      } catch (e) {
        docDate = docDate.toString();
      }
      
      let docIdStr = formatDID(row[0], row[4]);
      
      documents.push({
        id: docIdStr,
        name: row[1].toString(),
        date: docDate,
        type: row[3].toString(),
        dept: row[4].toString(),
        fileUrl: isAdmin && row[5] ? row[5].toString() : null,
        fileId: isAdmin && row[6] ? row[6].toString() : null,
        status: row[7] ? row[7].toString() : 'Pending',
        approvedBy: row[8] ? row[8].toString() : ''
      });
    }
    
    // Sort by Date descending
    documents.sort(function(a, b) {
      return new Date(b.date) - new Date(a.date);
    });
    
    return documents;
  } catch (err) {
    return [];
  }
}

function getOrCreateTrashSheet(ss) {
  let trashSheet = ss.getSheetByName('Trash');
  if (!trashSheet) {
    trashSheet = ss.insertSheet('Trash');
    trashSheet.appendRow(['DID', 'Name', 'Date', 'Type', 'Department', 'FileURL', 'FileID', 'DeletedAt', 'Status', 'ApprovedBy']);
  }
  return trashSheet;
}

function softDeleteRow(ss, mainSheet, trashSheet, docId, fileId) {
  if (fileId) {
    try {
      DriveApp.getFileById(fileId).setTrashed(true);
    } catch (e) {}
  }
  const data = mainSheet.getDataRange().getValues();
  for (let i = data.length - 1; i >= 1; i--) {
    let currentId = data[i][0].toString();
    let formattedCurrentId = formatDID(currentId, data[i][4]);
    if (currentId === docId || formattedCurrentId === docId) {
      const row = data[i];
      const deletedAt = Utilities.formatDate(new Date(), Session.getScriptTimeZone(), "dd-MMM-yyyy HH:mm");
      trashSheet.appendRow([row[0], row[1], row[2], row[3], row[4], row[5] || '', row[6] || '', deletedAt, row[7] || 'Pending', row[8] || '']);
      mainSheet.deleteRow(i + 1);
      return formattedCurrentId + ' - ' + row[1];
    }
  }
  return false;
}

function deleteDocument(docId, fileId, pass) {
  const role = getUserRole(pass);
  if (role !== 'Admin') {
    throw new Error('Permission denied: Only Admins can delete documents.');
  }
  try {
    const ss = SpreadsheetApp.openById(SHEET_ID);
    const sheet = ss.getSheetByName('Sheet1') || ss.getSheets()[0];
    const trashSheet = getOrCreateTrashSheet(ss);
    const deletedLabel = softDeleteRow(ss, sheet, trashSheet, docId, fileId);
    if (deletedLabel) {
      sendTelegramAlert('🗑️ <b>ឯកសារត្រូវបានលុបទៅធុងសំរាម</b>\n• ' + deletedLabel);
    }
    return { success: true, message: 'Document moved to Trash (can be restored).' };
  } catch (e) {
    return { success: false, message: 'Error deleting file: ' + e.message };
  }
}

function bulkDeleteDocuments(items, pass) {
  const role = getUserRole(pass);
  if (role !== 'Admin') {
    throw new Error('Permission denied: Only Admins can delete documents.');
  }
  try {
    const ss = SpreadsheetApp.openById(SHEET_ID);
    const sheet = ss.getSheetByName('Sheet1') || ss.getSheets()[0];
    const trashSheet = getOrCreateTrashSheet(ss);
    let count = 0;
    (items || []).forEach(function(item) {
      if (softDeleteRow(ss, sheet, trashSheet, item.docId, item.fileId)) count++;
    });
    if (count > 0) {
      sendTelegramAlert('🗑️ <b>លុបឯកសារជាក្រុម</b>\n• ចំនួន ' + count + ' ឯកសារត្រូវបានផ្ទេរទៅធុងសំរាម។');
    }
    return { success: true, message: count + ' document(s) moved to Trash.' };
  } catch (e) {
    return { success: false, message: 'Bulk delete error: ' + e.message };
  }
}

function getTrashedDocuments(pass) {
  const role = getUserRole(pass);
  if (role !== 'Admin') return [];
  try {
    const ss = SpreadsheetApp.openById(SHEET_ID);
    const trashSheet = ss.getSheetByName('Trash');
    if (!trashSheet) return [];
    const data = trashSheet.getDataRange().getValues();
    const list = [];
    for (let i = 1; i < data.length; i++) {
      let row = data[i];
      if (!row[0]) continue;
      let docDate = row[2];
      try {
        let dateObj = (docDate instanceof Date) ? docDate : new Date(docDate);
        docDate = !isNaN(dateObj.getTime())
          ? Utilities.formatDate(dateObj, Session.getScriptTimeZone(), "dd-MMM-yyyy")
          : docDate.toString();
      } catch (e) {
        docDate = docDate.toString();
      }
      list.push({
        rawId: row[0].toString(),
        id: formatDID(row[0], row[4]),
        name: row[1].toString(),
        date: docDate,
        type: row[3].toString(),
        dept: row[4].toString(),
        fileUrl: row[5] ? row[5].toString() : null,
        fileId: row[6] ? row[6].toString() : null,
        deletedAt: row[7] ? row[7].toString() : ''
      });
    }
    return list.reverse();
  } catch (e) {
    return [];
  }
}

function restoreDocument(docId, fileId, pass) {
  const role = getUserRole(pass);
  if (role !== 'Admin') {
    throw new Error('Permission denied: Only Admins can restore documents.');
  }
  try {
    if (fileId) {
      try {
        DriveApp.getFileById(fileId).setTrashed(false);
      } catch (e) {}
    }
    const ss = SpreadsheetApp.openById(SHEET_ID);
    const sheet = ss.getSheetByName('Sheet1') || ss.getSheets()[0];
    const trashSheet = ss.getSheetByName('Trash');
    if (!trashSheet) return { success: false, message: 'Trash is empty.' };
    const data = trashSheet.getDataRange().getValues();
    for (let i = data.length - 1; i >= 1; i--) {
      let currentId = data[i][0].toString();
      let formattedCurrentId = formatDID(currentId, data[i][4]);
      if (currentId === docId || formattedCurrentId === docId) {
        const row = data[i];
        sheet.appendRow([row[0], row[1], row[2], row[3], row[4], row[5] || '', row[6] || '', row[8] || 'Pending', row[9] || '']);
        trashSheet.deleteRow(i + 1);
        sendTelegramAlert('♻️ <b>ស្ដារឯកសារឡើងវិញ</b>\n• ' + formattedCurrentId + ' - ' + row[1]);
        return { success: true, message: 'Document restored successfully!' };
      }
    }
    return { success: false, message: 'Document not found in Trash.' };
  } catch (e) {
    return { success: false, message: 'Restore failed: ' + e.message };
  }
}

function permanentDeleteDocument(docId, pass) {
  const role = getUserRole(pass);
  if (role !== 'Admin') {
    throw new Error('Permission denied.');
  }
  try {
    const ss = SpreadsheetApp.openById(SHEET_ID);
    const trashSheet = ss.getSheetByName('Trash');
    if (!trashSheet) return { success: false, message: 'Trash is empty.' };
    const data = trashSheet.getDataRange().getValues();
    for (let i = data.length - 1; i >= 1; i--) {
      let currentId = data[i][0].toString();
      let formattedCurrentId = formatDID(currentId, data[i][4]);
      if (currentId === docId || formattedCurrentId === docId) {
        trashSheet.deleteRow(i + 1);
        return { success: true, message: 'Permanently deleted from Trash.' };
      }
    }
    return { success: false, message: 'Item not found.' };
  } catch (e) {
    return { success: false, message: 'Error: ' + e.message };
  }
}