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

function verifyPassword(pass) {
  return pass === ADMIN_PASSWORD;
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
  if (pass === ADMIN_PASSWORD) return 'Admin';
  
  const email = Session.getActiveUser().getEmail();
  
  // If email matches the admin list, or if testing with an empty email (unauthenticated test), return 'Admin'.
  if (ADMIN_EMAILS.indexOf(email) > -1 || email === "") { 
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
    
    // Create the file in the designated folder
    const file = folder.createFile(blob);
    fileUrl = file.getUrl();
    fileId = file.getId();
    
    // Optional: Allow anyone with the link to view (so standard users can preview/download)
    file.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW);
  }

  try {
    const ss = SpreadsheetApp.openById(SHEET_ID);
    const sheet = ss.getSheetByName('Sheet1') || ss.getSheets()[0];
    const formattedId = formatDID(docData.id, docData.department);
    
    // Format: [DID, Name, Date, Type, Department, FileUrl, FileId]
    sheet.appendRow([
      formattedId, 
      docData.name, 
      docData.date, 
      docData.type, 
      docData.department, 
      fileUrl, 
      fileId
    ]);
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

function getDocuments() {
  try {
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
        fileUrl: row[5] ? row[5].toString() : null,
        fileId: row[6] ? row[6].toString() : null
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

function deleteDocument(docId, fileId, pass) {
  const role = getUserRole(pass);
  if (role !== 'Admin') {
    throw new Error('Permission denied: Only Admins can delete documents.');
  }
  
  try {
    // 1. Delete from Drive
    if (fileId) {
      try {
        DriveApp.getFileById(fileId).setTrashed(true);
      } catch (e) {
        // File might not exist or already be trashed
      }
    }
    
    // 2. Delete from Google Sheet
    const ss = SpreadsheetApp.openById(SHEET_ID);
    const sheet = ss.getSheetByName('Sheet1') || ss.getSheets()[0];
    const data = sheet.getDataRange().getValues();
    
    for (let i = 1; i < data.length; i++) {
      let currentId = data[i][0].toString();
      let formattedCurrentId = formatDID(currentId, data[i][4]);
      
      if (currentId === docId || formattedCurrentId === docId) {
        sheet.deleteRow(i + 1); // +1 because sheet rows are 1-indexed
        break;
      }
    }
    
    return { success: true, message: 'Document deleted successfully.' };
  } catch(e) {
    return { success: false, message: 'Error deleting file: ' + e.message };
  }
}