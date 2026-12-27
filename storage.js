// שמירה קבועה של ההגדרות והתמונות במסד נתונים Postgres (למשל Neon).
// הדיסק בשרת החינמי נמחק בכל הפעלה מחדש, ולכן בעלייה משחזרים ממנו את הקבצים.
// בלי DATABASE_URL (למשל בהרצה מקומית) הכל נשמר בקבצים בלבד, כרגיל.
const fs = require('fs');
const path = require('path');
const { createHash } = require('crypto');

const ROOT = __dirname;
let db = null;
let queue = Promise.resolve(); // כתיבות לפי הסדר, כדי שגרסה ישנה לא תדרוס חדשה

function createPool() {
  const { Pool } = require('pg');
  const pool = new Pool({ connectionString: process.env.DATABASE_URL, max: 3 });
  pool.on('error', (err) => console.error('Database connection error:', err.message));
  return pool;
}

const keyOf = (filePath) => path.relative(ROOT, filePath).split(path.sep).join('/');

function upsert(key, content) {
  return db.query(
    'INSERT INTO files (path, content) VALUES ($1, $2) ON CONFLICT (path) DO UPDATE SET content = $2',
    [key, content]
  );
}

// משחזר את הקבצים השמורים לדיסק. השינוי האחרון קובע: קובץ הגדרות שעודכן בקוד מאז הפריסה
// הקודמת נשמר במסד, ואחרת נשארים השינויים שנעשו באתר.
async function init(configFiles, pool) {
  if (!pool && !process.env.DATABASE_URL) {
    console.log('DATABASE_URL not set: data is saved to local files only');
    return;
  }
  db = pool || createPool();
  await db.query('CREATE TABLE IF NOT EXISTS files (path TEXT PRIMARY KEY, content TEXT NOT NULL)');
  const { rows } = await db.query('SELECT path, content FROM files');
  const stored = new Map(rows.map((r) => [r.path, r.content]));

  // הסימון קיים רק אם הדיסק כבר שוחזר, ואז הקבצים בו אינם העותק מהקוד
  const marker = path.join(ROOT, '.restored');
  if (!fs.existsSync(marker)) {
    for (const file of configFiles) {
      if (!fs.existsSync(file)) continue;
      const key = keyOf(file);
      const content = fs.readFileSync(file).toString('base64');
      // ירידות שורה שונות בין Windows לשרת לא נחשבות שינוי
      const version = createHash('sha256').update(fs.readFileSync(file, 'utf8').replace(/\r\n/g, '\n')).digest('hex');
      if (stored.get('code:' + key) !== version) {
        // קודם הקובץ ואז הגרסה, כדי שכישלון באמצע ינוסה שוב בעלייה הבאה
        await upsert(key, content);
        await upsert('code:' + key, version);
        stored.set(key, content);
      }
    }
  }

  let restored = 0;
  for (const [key, content] of stored) {
    if (key.startsWith('code:')) continue;
    const target = path.join(ROOT, key);
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, Buffer.from(content, 'base64'));
    restored++;
  }
  fs.writeFileSync(marker, '');
  console.log(`Database ready: restored ${restored} files`);
}

// שומר במסד קובץ שכבר נכתב לדיסק
function persist(filePath) {
  if (!db) return Promise.resolve();
  const key = keyOf(filePath);
  const content = fs.readFileSync(filePath).toString('base64');
  const result = queue.then(() => upsert(key, content));
  queue = result.catch((err) => console.error(`Failed to save ${key} to database:`, err.message));
  return result;
}

// לשמירות שלא ממתינים להן: השגיאה כבר נרשמת ביומן
function persistLater(filePath) {
  persist(filePath).catch(() => {});
}

module.exports = { init, persist, persistLater };
