const fs = require('fs');
const path = require('path');

const file = path.join(__dirname, 'backend/server.js');
let code = fs.readFileSync(file, 'utf8');

const replacement = `app.use((req, res, next) => {
  const originalJson = res.json.bind(res);
  res.json = function (body) {
    const elapsed = Number(process.hrtime.bigint() - (req._startTime ?? process.hrtime.bigint())) / 1_000_000;
    console.log(\`[\${req.method}] \${req.originalUrl} → \${res.statusCode} (\${elapsed.toFixed(1)} ms)\`);

    // Standardize envelope
    let envelope;
    if (body && typeof body === 'object' && ('success' in body || 'error' in body)) {
      if (body.error !== undefined) {
        const { error, details, ...rest } = body;
        envelope = { success: false, data: Object.keys(rest).length ? rest : (details ? { details } : null), error };
      } else {
        const { success, data, error, ...rest } = body;
        if (data !== undefined && Object.keys(rest).length === 0) {
          envelope = { success, data, error: error || null };
        } else {
          envelope = { success, data: rest, error: null };
        }
      }
    } else {
      envelope = { success: res.statusCode < 400, data: body || null, error: null };
    }

    return originalJson(envelope);
  };
  next();
});`;

code = code.replace(/app\.use\(\(req, res, next\) => \{\s+const originalJson = res\.json\.bind\(res\);[\s\S]*?next\(\);\s+\}\);/, replacement);

fs.writeFileSync(file, code);
console.log('Patched server.js envelope wrapper.');
