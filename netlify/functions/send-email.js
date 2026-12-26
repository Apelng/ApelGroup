// Netlify function: website "Contact Us" form -> email to the team.
// Local dev (`netlify dev`) reads credentials from ../../.env; in production
// they come from the Netlify environment (EMAIL_USER / EMAIL_PASS).
if (process.env.NETLIFY_DEV === 'true') {
    try {
        require('dotenv').config({ path: '../../.env' });
    } catch (e) {
        /* dotenv is optional */
    }
}

const nodemailer = require('nodemailer');

const RECIPIENTS = 'customercare@apelasset.com, registrars@apelasset.com';
const LIMITS = { name: 100, email: 254, phone: 40, message: 5000 };
const MAX_BODY_BYTES = 16 * 1024;

const escapeHtml = (value = '') =>
    String(value)
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');

const EMAIL_RE = /^[A-Za-z0-9._%+'-]+@[A-Za-z0-9-]+(\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}$/;

const respond = (statusCode, body) => ({
    statusCode,
    headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
    body: JSON.stringify(body)
});

// Email template (every value is escaped: visitors control all of it)
const createEmailTemplate = (data) => `
<html>
    <head>
        <style>
            body { font-family: Arial, sans-serif; line-height: 1.6; color: #333; }
            .container { max-width: 600px; margin: 20px auto; padding: 20px; border: 1px solid #ddd; border-radius: 5px; }
            .header { color: #2c3e50; border-bottom: 2px solid #107b5f; padding-bottom: 10px; }
            .details { margin: 15px 0; }
            .label { font-weight: bold; color: #107b5f; }
        </style>
    </head>
    <body>
        <div class="container">
            <h2 class="header">New Contact Us Submission</h2>
            <div class="details">
                <p><span class="label">Name:</span> ${escapeHtml(data.name)}</p>
                <p><span class="label">Email:</span> ${escapeHtml(data.email)}</p>
                <p><span class="label">Phone:</span> ${escapeHtml(data.phone)}</p>
                <p><span class="label">Message:</span><br>${escapeHtml(data.message).replace(/\r?\n/g, '<br>')}</p>
            </div>
        </div>
    </body>
</html>
`;

// A browser on another website must not be able to drive this form. Requests
// without an Origin header (non-browser clients) are let through: we cannot
// stop those here, but validation and escaping below still apply to them.
const sameOrigin = (headers) => {
    const origin = headers.origin;
    if (!origin) return true;
    try {
        return new URL(origin).host === headers.host;
    } catch (e) {
        return false;
    }
};

// Returns { data } with cleaned fields, or { error } with a message safe to show.
const validate = (body) => {
    const src = body && typeof body === 'object' && !Array.isArray(body) ? body : {};
    const out = {};
    for (const key of ['name', 'email', 'phone', 'message']) {
        const raw = src[key];
        if (raw === undefined || raw === null || raw === '') {
            out[key] = '';
            continue;
        }
        if (typeof raw !== 'string') return { error: `Invalid ${key}` };
        out[key] = raw.trim();
        if (out[key].length > LIMITS[key]) return { error: `${key} is too long` };
    }
    if (!out.email || !out.message) return { error: 'Email and message are required fields' };
    if (!EMAIL_RE.test(out.email)) return { error: 'Please provide a valid email address' };
    // Single-line fields must never carry line breaks (header injection).
    for (const key of ['name', 'phone']) out[key] = out[key].replace(/[\r\n\u2028\u2029]+/g, ' ');
    return { data: out };
};

exports.handler = async (event) => {
    // Only allow POST requests
    if (event.httpMethod !== 'POST') {
        return respond(405, { error: 'Method Not Allowed' });
    }

    if (!sameOrigin(event.headers || {})) {
        return respond(403, { error: 'Forbidden' });
    }

    const { EMAIL_USER, EMAIL_PASS } = process.env;
    if (!EMAIL_USER || !EMAIL_PASS) {
        console.error('Missing EMAIL_USER or EMAIL_PASS environment variable');
        return respond(500, { error: 'Email service is not configured' });
    }

    const raw = event.isBase64Encoded
        ? Buffer.from(event.body || '', 'base64').toString('utf8')
        : event.body || '';
    if (Buffer.byteLength(raw, 'utf8') > MAX_BODY_BYTES) {
        return respond(413, { error: 'Request too large' });
    }

    let body;
    try {
        body = JSON.parse(raw || '{}');
    } catch (e) {
        return respond(400, { error: 'Invalid JSON body' });
    }

    const { data, error } = validate(body);
    if (error) return respond(400, { error });

    try {
        const transporter = nodemailer.createTransport({
            host: 'smtp.gmail.com',
            port: 465,
            secure: true,
            auth: { user: EMAIL_USER, pass: EMAIL_PASS }
        });

        await transporter.sendMail({
            from: `"Contact Us" <${EMAIL_USER}>`,
            to: RECIPIENTS,
            subject: 'New Contact Us Submission',
            html: createEmailTemplate(data),
            replyTo: data.email
        });

        return respond(200, { message: 'Email sent successfully' });
    } catch (err) {
        // Visible in Netlify > Functions > send-email > logs (no visitor data logged)
        console.error('sendMail failed:', err.code, err.responseCode, err.message);
        return respond(500, { error: 'Error sending email' });
    }
};
