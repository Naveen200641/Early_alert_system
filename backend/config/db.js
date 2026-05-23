const fs = require('fs');
const path = require('path');

const DATA_DIR = path.join(__dirname, '../data');

// Ensure data directory exists
if (!fs.existsSync(DATA_DIR)) {
  fs.mkdirSync(DATA_DIR, { recursive: true });
}

function getFilePath(table) {
  return path.join(DATA_DIR, `${table}.json`);
}

/**
 * Reads all records from a specified JSON data collection.
 * @param {string} table Name of the database table (e.g., 'users', 'targets')
 * @returns {Array} List of records
 */
function readData(table) {
  const filePath = getFilePath(table);
  if (!fs.existsSync(filePath)) {
    // Return empty list by default
    return [];
  }
  try {
    const data = fs.readFileSync(filePath, 'utf8');
    return JSON.parse(data || '[]');
  } catch (err) {
    console.error(`Error reading database file ${table}.json:`, err);
    return [];
  }
}

/**
 * Writes records to a specified JSON data collection.
 * @param {string} table Name of the database table
 * @param {Array} data List of records to persist
 * @returns {boolean} Whether saving was successful
 */
function writeData(table, data) {
  const filePath = getFilePath(table);
  try {
    fs.writeFileSync(filePath, JSON.stringify(data, null, 2), 'utf8');
    return true;
  } catch (err) {
    console.error(`Error writing database file ${table}.json:`, err);
    return false;
  }
}

module.exports = {
  readData,
  writeData
};
