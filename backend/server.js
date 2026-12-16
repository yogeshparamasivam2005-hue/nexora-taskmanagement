import express from 'express';
import cors from 'cors';
import crypto from 'crypto';
import dotenv from 'dotenv';
import path from 'path';
import fs from 'fs';
import { fileURLToPath } from 'url';
import nodemailer from 'nodemailer';
import { SinchClient } from '@sinch/sdk-core';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const rootDir = path.resolve(__dirname, '..');

dotenv.config({ path: path.join(rootDir, '.env') });

const app = express();
const PORT = process.env.PORT || 5000;

app.use(cors());
app.use(express.json({ limit: '10mb' }));

// In-memory OTP store and redacted audit logs (never logs plaintext OTPs or passwords)
const otpStore = new Map();
const smsOutbox = [];
const passwordAuditLogs = [];

function recordPasswordAuditEvent({
  userId = '',
  employeeName = '',
  department = '',
  actionType = 'Password Reset',
  status = 'Success',
  currentPasswordStatus = 'Active',
  date = '',
  time = '',
  timestampMs = Date.now()
}) {
  const now = new Date(Number(timestampMs) || Date.now());
  const cleanUserId = String(userId || '').trim();
  const cleanDate = String(date || now.toLocaleDateString('en-CA')).trim();
  const cleanTime = String(
    time ||
      now.toLocaleTimeString('en-IN', {
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
        hour12: true
      })
  ).trim();
  const entry = {
    id: `PWDAUD-${now.getTime()}-${Math.floor(Math.random() * 1000)}`,
    userId: cleanUserId,
    employeeName: String(employeeName || cleanUserId).trim(),
    department: String(department || '').trim(),
    actionType: actionType === 'Password Reset' ? 'Password Reset' : 'Password Changed',
    status: String(status || 'Success').trim(),
    currentPasswordStatus: currentPasswordStatus === 'Inactive' ? 'Inactive' : 'Active',
    date: cleanDate,
    time: cleanTime,
    lastChangedAt: `${cleanDate} • ${cleanTime}`,
    timestampMs: now.getTime()
  };
  passwordAuditLogs.unshift(entry);
  if (passwordAuditLogs.length > 500) {
    passwordAuditLogs.length = 500;
  }
  return entry;
}

const OTP_TTL_MS = 5 * 60 * 1000;
const OTP_RESEND_COOLDOWN_MS = 30 * 1000;
const OTP_MAX_ATTEMPTS = 5;
const RESET_TOKEN_TTL_MS = 10 * 60 * 1000;

const normalizePhone = (phone = '') => String(phone).replace(/\D/g, '');
const phonesMatch = (inputPhone = '', registeredPhone = '') => {
  const a = normalizePhone(inputPhone);
  const b = normalizePhone(registeredPhone);
  if (!a || !b) return false;
  if (a === b) return true;
  return a.length >= 10 && b.length >= 10 && a.slice(-10) === b.slice(-10);
};
const formatE164 = (phone = '') => {
  const raw = String(phone || '').trim();
  const digits = normalizePhone(raw);
  if (!digits) return '';
  if (raw.startsWith('+') || digits.length > 10) return `+${digits}`;
  const defaultCode = normalizePhone(process.env.SMS_DEFAULT_COUNTRY_CODE || '91') || '91';
  return `+${defaultCode}${digits}`;
};
const maskPhone = (phone = '') => {
  const digits = normalizePhone(phone);
  if (digits.length <= 4) return digits;
  return `${'*'.repeat(digits.length - 4)}${digits.slice(-4)}`;
};

const getSinchVerificationCredentials = () => {
  const applicationKey = (
    process.env.SINCH_APPLICATION_KEY ||
    process.env.SINCH_APP_KEY ||
    process.env.VERIFICATION_APPLICATION_KEY ||
    ''
  ).trim();
  const applicationSecret = (
    process.env.SINCH_APPLICATION_SECRET ||
    process.env.SINCH_APP_SECRET ||
    process.env.VERIFICATION_APPLICATION_SECRET ||
    ''
  ).trim();
  return applicationKey && applicationSecret ? { applicationKey, applicationSecret } : null;
};

const hasConfiguredSmsGateway = () =>
  Boolean(
    getSinchVerificationCredentials() ||
      (process.env.TWILIO_ACCOUNT_SID &&
        process.env.TWILIO_AUTH_TOKEN &&
        process.env.TWILIO_FROM_NUMBER) ||
      process.env.MSG91_AUTH_KEY ||
      process.env.FAST2SMS_API_KEY ||
      process.env.TEXTBELT_API_KEY ||
      process.env.SMS_GATEWAY_URL
  );

const maskEmail = (email = '') => {
  const clean = String(email || '').trim();
  const atIdx = clean.indexOf('@');
  if (atIdx <= 1) return clean ? '***' : '';
  const local = clean.slice(0, atIdx);
  const domain = clean.slice(atIdx);
  return `${local[0]}${'*'.repeat(Math.max(2, local.length - 2))}${local.slice(-1)}${domain}`;
};

const isValidEmail = (email = '') =>
  /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(email || '').trim());

const escapeHtml = (value = '') =>
  String(value || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');

const extractBareEmail = (value = '') => {
  const raw = String(value || '').trim();
  const bracketMatch = raw.match(/<([^>]+)>/);
  const candidate = (bracketMatch ? bracketMatch[1] : raw).trim();
  return isValidEmail(candidate) ? candidate : '';
};

const formatSenderHeader = (companyName = '', senderEmail = '') => {
  const cleanEmail = String(senderEmail || '').trim();
  const cleanName = String(companyName || '')
    .replace(/[\r\n<>"]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return cleanName ? `"${cleanName}" <${cleanEmail}>` : cleanEmail;
};

const getSmtpConfig = () => {
  const gmailUser = String(process.env.GMAIL_USER || '').trim();
  const gmailPass = String(process.env.GMAIL_APP_PASSWORD || '').replace(/\s+/g, '');
  if (gmailUser && gmailPass) {
    return {
      host: 'smtp.gmail.com',
      port: 465,
      secure: true,
      user: gmailUser,
      pass: gmailPass,
      from: String(process.env.EMAIL_FROM || `Nexora Task One <${gmailUser}>`).trim()
    };
  }
  const host = String(process.env.SMTP_HOST || '').trim();
  const user = String(process.env.SMTP_USER || '').trim();
  const pass = String(process.env.SMTP_PASS || '').trim();
  if (host && user && pass) {
    const port = Number(process.env.SMTP_PORT || 587);
    const secure =
      String(process.env.SMTP_SECURE || '').toLowerCase() === 'true' || port === 465;
    return {
      host,
      port,
      secure,
      user,
      pass,
      from: String(process.env.EMAIL_FROM || `Nexora Task One <${user}>`).trim()
    };
  }
  return null;
};

const hasConfiguredEmailGateway = () =>
  Boolean(
    getSmtpConfig() ||
      (process.env.RESEND_API_KEY && process.env.EMAIL_FROM) ||
      (process.env.SENDGRID_API_KEY && process.env.EMAIL_FROM) ||
      (process.env.MAILGUN_API_KEY && process.env.MAILGUN_DOMAIN) ||
      process.env.EMAIL_WEBHOOK_URL
  );

const getRecoveryMode = () => {
  if (hasConfiguredEmailGateway()) return 'email_otp';
  if (hasConfiguredSmsGateway()) return 'sms_otp';
  return 'email_otp';
};

async function deliverEmailOtp({ toEmail, fromEmail = '', companyName = '', userId, otp }) {
  const resolvedCompany = String(companyName || '').trim() || 'Techconz Nexora Task One';
  const cleanFromEmail = extractBareEmail(fromEmail);
  const mailRef = crypto.randomBytes(2).toString('hex').toUpperCase();
  const issuedTime = new Date().toLocaleTimeString('en-IN', {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: true
  });
  const subject = `${resolvedCompany} — Password Reset OTP (${userId} #${mailRef})`;
  const textBody = `Hello ${userId},\n\nYour password reset verification OTP (Ref #${mailRef}, sent at ${issuedTime}) is: ${otp}\n\nThis code is valid for 5 minutes. Always use the most recent email if you requested multiple codes.\n\n— ${resolvedCompany}`;
  const htmlBody = `
    <div style="font-family: Arial, sans-serif; max-width: 480px; margin: 0 auto; padding: 20px; border: 1px solid #e2e8f0; border-radius: 12px;">
      <h2 style="margin: 0 0 8px; color: #0f172a;">Password Reset OTP</h2>
      <p style="margin: 0 0 16px; color: #475569; font-size: 14px;">
        Use the verification code below to reset the password for User ID <strong>${escapeHtml(userId)}</strong> on <strong>${escapeHtml(resolvedCompany)}</strong> (Ref <strong>#${mailRef}</strong> • ${escapeHtml(issuedTime)}):
      </p>
      <div style="padding: 14px 20px; background: #eef2ff; border: 1px solid #c7d2fe; border-radius: 10px; text-align: center; font-size: 28px; font-weight: 800; letter-spacing: 6px; color: #312e81; font-family: monospace;">
        ${escapeHtml(otp)}
      </div>
      <p style="margin: 16px 0 0; color: #64748b; font-size: 12px;">
        This OTP expires in <strong>5 minutes</strong>. If you requested more than once, only the newest email's code is valid.
      </p>
    </div>
  `;

  // 1. Standard SMTP / Gmail App Password (nodemailer)
  const smtp = getSmtpConfig();
  if (smtp) {
    const dynamicFromHeader = cleanFromEmail
      ? formatSenderHeader(resolvedCompany, cleanFromEmail)
      : smtp.from;
    const transporter = nodemailer.createTransport({
      host: smtp.host,
      port: smtp.port,
      secure: smtp.secure,
      auth: {
        user: smtp.user,
        pass: smtp.pass
      },
      connectionTimeout: 10000,
      greetingTimeout: 10000,
      socketTimeout: 12000
    });

    await transporter.sendMail({
      from: dynamicFromHeader,
      ...(cleanFromEmail ? { replyTo: cleanFromEmail } : {}),
      to: toEmail,
      subject,
      text: textBody,
      html: htmlBody,
      headers: {
        'X-Entity-Ref-ID': mailRef
      }
    });
    return {
      provider: 'smtp-email',
      status: 'sent',
      senderEmail: cleanFromEmail || extractBareEmail(smtp.from) || smtp.user
    };
  }

  if (process.env.RESEND_API_KEY && (cleanFromEmail || process.env.EMAIL_FROM)) {
    const fromHeader = cleanFromEmail
      ? formatSenderHeader(resolvedCompany, cleanFromEmail)
      : process.env.EMAIL_FROM;
    const res = await fetchWithTimeout('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${process.env.RESEND_API_KEY}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        from: fromHeader,
        to: [toEmail],
        subject,
        text: textBody,
        html: htmlBody
      })
    });
    const payload = await res.json().catch(() => ({}));
    if (!res.ok) {
      const err = new Error(payload?.message || `Resend email failed with status ${res.status}.`);
      err.statusCode = 502;
      throw err;
    }
    return {
      provider: 'resend-email',
      status: 'sent',
      senderEmail: cleanFromEmail || extractBareEmail(process.env.EMAIL_FROM)
    };
  }

  if (process.env.SENDGRID_API_KEY && (cleanFromEmail || process.env.EMAIL_FROM)) {
    const senderAddr = cleanFromEmail || extractBareEmail(process.env.EMAIL_FROM) || process.env.EMAIL_FROM;
    const res = await fetchWithTimeout('https://api.sendgrid.com/v3/mail/send', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${process.env.SENDGRID_API_KEY}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        personalizations: [{ to: [{ email: toEmail }] }],
        from: { email: senderAddr, name: resolvedCompany },
        subject,
        content: [
          { type: 'text/plain', value: textBody },
          { type: 'text/html', value: htmlBody }
        ]
      })
    });
    if (!res.ok) {
      const err = new Error(`SendGrid email failed with status ${res.status}.`);
      err.statusCode = 502;
      throw err;
    }
    return {
      provider: 'sendgrid-email',
      status: 'sent',
      senderEmail: senderAddr
    };
  }

  if (process.env.MAILGUN_API_KEY && process.env.MAILGUN_DOMAIN) {
    const fromHeader = cleanFromEmail
      ? formatSenderHeader(resolvedCompany, cleanFromEmail)
      : process.env.EMAIL_FROM || `${resolvedCompany} <postmaster@${process.env.MAILGUN_DOMAIN}>`;
    const auth = Buffer.from(`api:${process.env.MAILGUN_API_KEY}`).toString('base64');
    const params = new URLSearchParams({
      from: fromHeader,
      to: toEmail,
      subject,
      text: textBody,
      html: htmlBody
    });
    const res = await fetchWithTimeout(
      `https://api.mailgun.net/v3/${process.env.MAILGUN_DOMAIN}/messages`,
      {
        method: 'POST',
        headers: {
          Authorization: `Basic ${auth}`,
          'Content-Type': 'application/x-www-form-urlencoded'
        },
        body: params
      }
    );
    const payload = await res.json().catch(() => ({}));
    if (!res.ok) {
      const err = new Error(payload?.message || `Mailgun email failed with status ${res.status}.`);
      err.statusCode = 502;
      throw err;
    }
    return {
      provider: 'mailgun-email',
      status: 'sent',
      senderEmail: cleanFromEmail || extractBareEmail(fromHeader)
    };
  }

  if (process.env.EMAIL_WEBHOOK_URL) {
    const res = await fetchWithTimeout(process.env.EMAIL_WEBHOOK_URL, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(process.env.EMAIL_WEBHOOK_TOKEN
          ? { Authorization: `Bearer ${process.env.EMAIL_WEBHOOK_TOKEN}` }
          : {})
      },
      body: JSON.stringify({
        from: cleanFromEmail || extractBareEmail(process.env.EMAIL_FROM),
        companyName: resolvedCompany,
        to: toEmail,
        userId,
        subject,
        text: textBody,
        html: htmlBody,
        otp
      })
    });
    const payload = await res.json().catch(() => ({}));
    if (!res.ok || payload?.success === false) {
      const err = new Error(payload?.message || `Email gateway failed with status ${res.status}.`);
      err.statusCode = 502;
      throw err;
    }
    return {
      provider: 'email-webhook',
      status: 'sent',
      senderEmail: cleanFromEmail || extractBareEmail(process.env.EMAIL_FROM)
    };
  }

  const err = new Error(
    'Email SMTP service is not configured on the server. Set SMTP_HOST, SMTP_USER, and SMTP_PASS (or GMAIL_USER and GMAIL_APP_PASSWORD) in .env to deliver OTP emails.'
  );
  err.statusCode = 503;
  throw err;
}

async function fetchWithTimeout(url, options = {}, timeoutMs = 10000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...options, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

async function deliverSms({ to, message, otp }) {
  const cleanPhone = normalizePhone(to);
  const e164Phone = formatE164(to);

  // 1. Twilio SMS Gateway
  if (
    process.env.TWILIO_ACCOUNT_SID &&
    process.env.TWILIO_AUTH_TOKEN &&
    process.env.TWILIO_FROM_NUMBER
  ) {
    const auth = Buffer.from(
      `${process.env.TWILIO_ACCOUNT_SID}:${process.env.TWILIO_AUTH_TOKEN}`
    ).toString('base64');
    const params = new URLSearchParams({
      To: e164Phone,
      From: process.env.TWILIO_FROM_NUMBER,
      Body: message
    });

    const res = await fetchWithTimeout(
      `https://api.twilio.com/2010-04-01/Accounts/${process.env.TWILIO_ACCOUNT_SID}/Messages.json`,
      {
        method: 'POST',
        headers: {
          Authorization: `Basic ${auth}`,
          'Content-Type': 'application/x-www-form-urlencoded'
        },
        body: params
      }
    );

    const payload = await res.json().catch(() => ({}));
    if (!res.ok) {
      const err = new Error(payload?.message || `Twilio SMS failed with status ${res.status}.`);
      err.statusCode = 502;
      throw err;
    }
    return { provider: 'twilio', status: payload?.status || 'sent' };
  }

  // 2. MSG91 SMS Gateway (Flow API or OTP API)
  if (process.env.MSG91_AUTH_KEY) {
    const mobileWithCountry = cleanPhone.length === 10
      ? `${normalizePhone(process.env.SMS_DEFAULT_COUNTRY_CODE || '91') || '91'}${cleanPhone}`
      : cleanPhone;

    const useFlowApi = Boolean(process.env.MSG91_TEMPLATE_ID);
    const endpoint = useFlowApi
      ? 'https://control.msg91.com/api/v5/flow/'
      : 'https://control.msg91.com/api/v5/otp';
    const bodyPayload = useFlowApi
      ? {
          template_id: process.env.MSG91_TEMPLATE_ID,
          sender: process.env.MSG91_SENDER_ID || 'NEXORA',
          short_url: '0',
          recipients: [{ mobiles: mobileWithCountry, otp, var1: otp }]
        }
      : {
          mobile: mobileWithCountry,
          otp,
          otp_expiry: 5
        };

    const res = await fetchWithTimeout(endpoint, {
      method: 'POST',
      headers: {
        authkey: process.env.MSG91_AUTH_KEY,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify(bodyPayload)
    });

    const payload = await res.json().catch(() => ({}));
    if (!res.ok || payload?.type === 'error') {
      const err = new Error(payload?.message || `MSG91 SMS failed with status ${res.status}.`);
      err.statusCode = 502;
      throw err;
    }
    return { provider: 'msg91', status: 'sent' };
  }

  // 3. Fast2SMS Gateway
  if (process.env.FAST2SMS_API_KEY) {
    const mobileTenDigits = cleanPhone.length > 10 ? cleanPhone.slice(-10) : cleanPhone;
    const res = await fetchWithTimeout('https://www.fast2sms.com/dev/bulkV2', {
      method: 'POST',
      headers: {
        authorization: process.env.FAST2SMS_API_KEY,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        route: process.env.FAST2SMS_ROUTE || 'otp',
        variables_values: otp,
        numbers: mobileTenDigits
      })
    });

    const payload = await res.json().catch(() => ({}));
    if (!res.ok || payload?.return === false) {
      const msg = Array.isArray(payload?.message) ? payload.message.join(', ') : payload?.message;
      const err = new Error(msg || `Fast2SMS delivery failed with status ${res.status}.`);
      err.statusCode = 502;
      throw err;
    }
    return { provider: 'fast2sms', status: 'sent' };
  }

  // 4. Textbelt SMS Gateway
  if (process.env.TEXTBELT_API_KEY) {
    const res = await fetchWithTimeout('https://textbelt.com/text', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        phone: e164Phone,
        message,
        key: process.env.TEXTBELT_API_KEY
      })
    });

    const payload = await res.json().catch(() => ({}));
    if (!res.ok || payload?.success === false) {
      const err = new Error(payload?.error || `Textbelt SMS failed with status ${res.status}.`);
      err.statusCode = 502;
      throw err;
    }
    return { provider: 'textbelt', status: 'sent' };
  }

  // 5. Custom SMS Webhook Gateway
  if (process.env.SMS_GATEWAY_URL) {
    const res = await fetchWithTimeout(process.env.SMS_GATEWAY_URL, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(process.env.SMS_GATEWAY_TOKEN
          ? { Authorization: `Bearer ${process.env.SMS_GATEWAY_TOKEN}` }
          : {})
      },
      body: JSON.stringify({ to: e164Phone, phoneDigits: cleanPhone, message, otp })
    });

    const payload = await res.json().catch(() => ({}));
    if (!res.ok || payload?.success === false) {
      const err = new Error(payload?.message || `SMS gateway failed with status ${res.status}.`);
      err.statusCode = 502;
      throw err;
    }
    return { provider: 'webhook', status: 'sent' };
  }

  const err = new Error(
    'SMS gateway is not configured on the server. Configure Sinch Verification (SINCH_APPLICATION_KEY & SINCH_APPLICATION_SECRET), Twilio, MSG91, Fast2SMS, Textbelt, or SMS_GATEWAY_URL in environment variables.'
  );
  err.statusCode = 503;
  throw err;
}

app.get('/api/health', (_req, res) => {
  res.json({
    status: 'ok',
    service: 'Techconz Nexora Tasks Management API',
    emailConfigured: hasConfiguredEmailGateway(),
    smsConfigured: hasConfiguredSmsGateway(),
    recoveryMode: getRecoveryMode()
  });
});

app.get('/api/auth/recovery-config', (_req, res) => {
  const emailConfigured = hasConfiguredEmailGateway();
  const smsConfigured = hasConfiguredSmsGateway();
  res.json({
    success: true,
    emailConfigured,
    smsConfigured,
    mode: getRecoveryMode()
  });
});

app.post('/api/auth/send-email-otp', async (req, res) => {
  try {
    const { userId, email, registeredEmail, senderEmail, companyName } = req.body || {};
    const cleanUserId = String(userId || '').trim();
    const expectedEmail = String(registeredEmail || '').trim().toLowerCase();
    const inputEmail = String(email || '').trim().toLowerCase();
    const hasExplicitSender = senderEmail !== undefined;
    const cleanSenderEmail = extractBareEmail(senderEmail);

    if (hasExplicitSender && !cleanSenderEmail) {
      return res.status(400).json({
        success: false,
        message: 'No valid Official Email address is configured in Company Setup.'
      });
    }

    if (!cleanUserId || !expectedEmail || !isValidEmail(expectedEmail)) {
      return res.status(400).json({
        success: false,
        message: 'No valid registered email address is found in User Management for this User ID.'
      });
    }
    if (inputEmail && inputEmail !== expectedEmail) {
      return res.status(400).json({
        success: false,
        message: 'Entered email does not match the registered email in User Management.'
      });
    }

    const storeKey = cleanUserId.toLowerCase();
    const now = Date.now();
    const existing = otpStore.get(storeKey);
    if (existing && existing.createdAt && now - existing.createdAt < OTP_RESEND_COOLDOWN_MS) {
      const retryAfterSeconds = Math.max(
        1,
        Math.ceil((OTP_RESEND_COOLDOWN_MS - (now - existing.createdAt)) / 1000)
      );
      return res.status(429).json({
        success: false,
        retryAfterSeconds,
        message: `Please wait ${retryAfterSeconds}s before requesting another OTP.`
      });
    }

    const otp = String(crypto.randomInt(100000, 1000000));
    const delivery = await deliverEmailOtp({
      toEmail: expectedEmail,
      fromEmail: cleanSenderEmail,
      companyName,
      userId: cleanUserId,
      otp
    });
    const sentAt = Date.now();
    const expiresAt = sentAt + OTP_TTL_MS;

    otpStore.set(storeKey, {
      mode: 'email-otp',
      verificationId: null,
      otp,
      phone: null,
      senderEmail: delivery.senderEmail || cleanSenderEmail || null,
      email: expectedEmail,
      createdAt: sentAt,
      expiresAt,
      attempts: 0,
      verified: false,
      resetToken: null,
      resetTokenExpiresAt: null
    });

    const maskedTarget = maskEmail(expectedEmail);
    const activeSender = delivery.senderEmail || cleanSenderEmail || '';
    return res.json({
      success: true,
      message: activeSender
        ? `OTP sent from ${activeSender} to registered email ${maskedTarget}.`
        : `OTP sent successfully to registered email ${maskedTarget}.`,
      senderEmail: activeSender,
      maskedEmail: maskedTarget,
      maskedTarget,
      provider: delivery.provider,
      expiresAt,
      expiresInSeconds: Math.floor(OTP_TTL_MS / 1000),
      resendAfterSeconds: Math.floor(OTP_RESEND_COOLDOWN_MS / 1000),
      minOtpLength: 6,
      maxOtpLength: 6
    });
  } catch (err) {
    const statusCode = Number(err?.statusCode) || 500;
    return res.status(statusCode).json({
      success: false,
      message: err?.message || 'Failed to send Email OTP.'
    });
  }
});

app.post('/api/auth/send-otp', async (req, res) => {
  try {
    const { userId, phone, registeredPhone } = req.body || {};
    const cleanUserId = String(userId || '').trim();
    const cleanPhone = normalizePhone(phone);
    const expectedPhoneRaw = String(registeredPhone || '').trim();
    const expectedPhoneDigits = normalizePhone(expectedPhoneRaw);

    if (!cleanUserId) {
      return res.status(400).json({
        success: false,
        message: 'User ID is required.'
      });
    }

    if (expectedPhoneDigits.length < 7) {
      return res.status(400).json({
        success: false,
        message: 'No valid phone number is registered for this User ID in User Management.'
      });
    }

    if (cleanPhone.length < 7) {
      return res.status(400).json({
        success: false,
        message: 'Please enter a valid registered mobile number.'
      });
    }

    if (!phonesMatch(cleanPhone, expectedPhoneDigits)) {
      return res.status(400).json({
        success: false,
        message: 'Entered phone number does not match the number registered in User Management.'
      });
    }

    const storeKey = cleanUserId.toLowerCase();
    const now = Date.now();
    const existing = otpStore.get(storeKey);
    if (existing && existing.createdAt && now - existing.createdAt < OTP_RESEND_COOLDOWN_MS) {
      const retryAfterSeconds = Math.max(
        1,
        Math.ceil((OTP_RESEND_COOLDOWN_MS - (now - existing.createdAt)) / 1000)
      );
      return res.status(429).json({
        success: false,
        retryAfterSeconds,
        message: `Please wait ${retryAfterSeconds}s before requesting another OTP.`
      });
    }

    const deliveryTarget = expectedPhoneRaw || expectedPhoneDigits;
    const e164Target = formatE164(deliveryTarget);
    const sinchCreds = getSinchVerificationCredentials();
    const sentAt = Date.now();
    const expiresAt = sentAt + OTP_TTL_MS;

    let provider = '';
    let status = 'sent';
    let minOtpLength = 6;
    let maxOtpLength = 6;

    if (sinchCreds) {
      const sinch = new SinchClient({
        applicationKey: sinchCreds.applicationKey,
        applicationSecret: sinchCreds.applicationSecret
      });
      const sinchRes = await sinch.verification.verifications.startSms({
        startVerificationWithSmsRequestBody: {
          identity: {
            type: 'number',
            endpoint: e164Target
          },
          reference: `fp-${storeKey}-${sentAt}`
        }
      });

      if (!sinchRes?.id) {
        const err = new Error('Sinch Verification did not return a verification ID.');
        err.statusCode = 502;
        throw err;
      }

      provider = 'sinch-verification';
      minOtpLength = 4;
      maxOtpLength = 8;

      otpStore.set(storeKey, {
        mode: 'sinch-verification',
        verificationId: sinchRes.id,
        otp: null,
        phone: expectedPhoneDigits,
        createdAt: sentAt,
        expiresAt,
        attempts: 0,
        verified: false,
        resetToken: null,
        resetTokenExpiresAt: null
      });
    } else {
      const otp = String(crypto.randomInt(100000, 1000000));
      const message = `Your Nexora Task One password reset OTP is ${otp}. Valid for 5 minutes. Do not share this code.`;
      const delivery = await deliverSms({ to: deliveryTarget, message, otp });
      provider = delivery.provider;
      status = delivery.status;

      otpStore.set(storeKey, {
        mode: 'local-otp',
        verificationId: null,
        otp,
        phone: expectedPhoneDigits,
        createdAt: sentAt,
        expiresAt,
        attempts: 0,
        verified: false,
        resetToken: null,
        resetTokenExpiresAt: null
      });
    }

    smsOutbox.unshift({
      id: `SMS-${sentAt}`,
      userId: cleanUserId,
      maskedTo: maskPhone(expectedPhoneDigits),
      provider,
      status,
      sentAt: new Date(sentAt).toISOString()
    });
    if (smsOutbox.length > 50) smsOutbox.pop();

    const maskedTarget = maskPhone(expectedPhoneDigits);
    return res.json({
      success: true,
      message: `OTP sent successfully to registered mobile ${maskedTarget}.`,
      maskedPhone: maskedTarget,
      provider,
      status,
      expiresAt,
      expiresInSeconds: Math.floor(OTP_TTL_MS / 1000),
      resendAfterSeconds: Math.floor(OTP_RESEND_COOLDOWN_MS / 1000),
      minOtpLength,
      maxOtpLength
    });
  } catch (err) {
    const statusCode = Number(err?.statusCode || err?.status) || 500;
    return res.status(statusCode).json({
      success: false,
      message: err?.message || 'Failed to send OTP SMS.'
    });
  }
});

app.post('/api/auth/verify-otp', async (req, res) => {
  try {
    const { userId, otp } = req.body || {};
    const storeKey = String(userId || '').trim().toLowerCase();
    const entered = String(otp || '').trim();
    const record = otpStore.get(storeKey);

    if (!storeKey || !record) {
      return res.status(400).json({
        success: false,
        message: 'No active OTP request found. Please generate a new OTP.'
      });
    }

    if (Date.now() > record.expiresAt) {
      otpStore.delete(storeKey);
      return res.status(400).json({
        success: false,
        expired: true,
        message: 'OTP has expired. Please request a new OTP.'
      });
    }

    if (record.mode === 'sinch-verification') {
      if (!/^[A-Za-z0-9]{4,8}$/.test(entered)) {
        return res.status(400).json({
          success: false,
          message: 'Please enter the OTP code received on your phone.'
        });
      }

      const sinchCreds = getSinchVerificationCredentials();
      if (!sinchCreds || !record.verificationId) {
        return res.status(503).json({
          success: false,
          message: 'Sinch Verification credentials are not available on the server.'
        });
      }

      const sinch = new SinchClient({
        applicationKey: sinchCreds.applicationKey,
        applicationSecret: sinchCreds.applicationSecret
      });
      const reportRes = await sinch.verification.verifications.reportSmsById({
        id: record.verificationId,
        reportSmsVerificationByIdRequestBody: {
          sms: { code: entered }
        }
      });

      if (reportRes?.status !== 'SUCCESSFUL') {
        if (reportRes?.reason === 'Expired') {
          otpStore.delete(storeKey);
          return res.status(400).json({
            success: false,
            expired: true,
            message: 'OTP has expired. Please request a new OTP.'
          });
        }
        record.attempts = (record.attempts || 0) + 1;
        if (record.attempts >= OTP_MAX_ATTEMPTS) {
          otpStore.delete(storeKey);
          return res.status(429).json({
            success: false,
            message: 'Too many invalid OTP attempts. Please request a new OTP.'
          });
        }
        const remaining = OTP_MAX_ATTEMPTS - record.attempts;
        return res.status(400).json({
          success: false,
          attemptsRemaining: remaining,
          message: `${reportRes?.reason || 'Invalid OTP code.'} (${remaining} attempt${remaining === 1 ? '' : 's'} remaining.)`
        });
      }

      const resetToken = crypto.randomBytes(24).toString('hex');
      record.verificationId = null;
      record.verified = true;
      record.resetToken = resetToken;
      record.resetTokenExpiresAt = Date.now() + RESET_TOKEN_TTL_MS;

      return res.json({
        success: true,
        resetToken,
        message: 'OTP verified successfully. You may now set your new password.'
      });
    }

    if (!/^\d{6}$/.test(entered)) {
      return res.status(400).json({
        success: false,
        message: 'Please enter a valid 6-digit OTP.'
      });
    }

    if (!record.otp) {
      return res.status(400).json({
        success: false,
        message: 'No active OTP request found. Please generate a new OTP.'
      });
    }

    const enteredBuf = Buffer.from(entered, 'utf8');
    const storedBuf = Buffer.from(record.otp, 'utf8');
    const isMatch =
      enteredBuf.length === storedBuf.length && crypto.timingSafeEqual(enteredBuf, storedBuf);

    if (!isMatch) {
      record.attempts = (record.attempts || 0) + 1;
      if (record.attempts >= OTP_MAX_ATTEMPTS) {
        otpStore.delete(storeKey);
        return res.status(429).json({
          success: false,
          message: 'Too many invalid OTP attempts. Please request a new OTP.'
        });
      }
      const remaining = OTP_MAX_ATTEMPTS - record.attempts;
      return res.status(400).json({
        success: false,
        attemptsRemaining: remaining,
        message: `Invalid OTP code. ${remaining} attempt${remaining === 1 ? '' : 's'} remaining.`
      });
    }

    const resetToken = crypto.randomBytes(24).toString('hex');
    record.otp = null;
    record.verified = true;
    record.resetToken = resetToken;
    record.resetTokenExpiresAt = Date.now() + RESET_TOKEN_TTL_MS;

    return res.json({
      success: true,
      resetToken,
      message: 'OTP verified successfully. You may now set your new password.'
    });
  } catch (err) {
    const statusCode = Number(err?.statusCode || err?.status) || 500;
    return res.status(statusCode).json({
      success: false,
      message: err?.message || 'OTP verification failed.'
    });
  }
});

app.post('/api/auth/complete-reset', (req, res) => {
  const { userId, resetToken } = req.body || {};
  const storeKey = String(userId || '').trim().toLowerCase();
  const record = otpStore.get(storeKey);

  if (
    !record ||
    !record.verified ||
    !record.resetToken ||
    !resetToken ||
    Date.now() > record.resetTokenExpiresAt
  ) {
    otpStore.delete(storeKey);
    return res.status(400).json({
      success: false,
      message: 'OTP verification session expired or invalid. Please verify OTP again.'
    });
  }

  const tokenBuf = Buffer.from(String(resetToken), 'utf8');
  const storedBuf = Buffer.from(record.resetToken, 'utf8');
  if (tokenBuf.length !== storedBuf.length || !crypto.timingSafeEqual(tokenBuf, storedBuf)) {
    return res.status(400).json({
      success: false,
      message: 'Invalid verification token. Please verify OTP again.'
    });
  }

  otpStore.delete(storeKey);
  recordPasswordAuditEvent({
    userId: String(userId || storeKey).trim(),
    actionType: 'Password Reset',
    status: 'Success'
  });
  return res.json({ success: true, message: 'Password reset verified and completed.' });
});

function requireAdminRole(req, res, next) {
  const callerRole = String(req.headers['x-user-role'] || '').trim();
  if (callerRole !== 'Admin') {
    return res.status(403).json({
      success: false,
      message: 'Access denied. Only Admin users can access password change history or perform Admin password resets.'
    });
  }
  return next();
}

app.get('/api/auth/password-audit', requireAdminRole, (_req, res) => {
  const sanitized = passwordAuditLogs.map(
    ({
      id,
      userId,
      employeeName,
      department,
      actionType,
      status,
      currentPasswordStatus,
      date,
      time,
      lastChangedAt,
      timestampMs
    }) => ({
      id,
      userId,
      employeeName,
      department,
      actionType,
      status,
      currentPasswordStatus,
      date,
      time,
      lastChangedAt,
      timestampMs
    })
  );
  return res.json({ success: true, logs: sanitized });
});

app.post('/api/auth/admin-password-reset', requireAdminRole, (req, res) => {
  const { targetUserId, employeeName, department, date, time, timestampMs } = req.body || {};
  const cleanUserId = String(targetUserId || '').trim();
  if (!cleanUserId) {
    return res.status(400).json({ success: false, message: 'Target User ID is required.' });
  }
  // Passwords and hashes are never accepted, stored, or returned by audit APIs.
  const entry = recordPasswordAuditEvent({
    userId: cleanUserId,
    employeeName: employeeName || cleanUserId,
    department: department || '',
    actionType: 'Password Reset',
    status: 'Success',
    currentPasswordStatus: 'Active',
    date,
    time,
    timestampMs
  });
  return res.json({
    success: true,
    auditId: entry.id,
    currentPasswordStatus: entry.currentPasswordStatus,
    message: 'Admin password reset verified and recorded.'
  });
});

app.post('/api/auth/password-audit', (req, res) => {
  const {
    userId,
    employeeName,
    department,
    actionType,
    status,
    currentPasswordStatus,
    date,
    time,
    timestampMs
  } = req.body || {};
  const cleanUserId = String(userId || '').trim();
  if (!cleanUserId) {
    return res.status(400).json({ success: false, message: 'User ID is required for audit logging.' });
  }
  const entry = recordPasswordAuditEvent({
    userId: cleanUserId,
    employeeName,
    department,
    actionType,
    status,
    currentPasswordStatus,
    date,
    time,
    timestampMs
  });
  return res.json({ success: true, auditId: entry.id });
});

app.get('/api/auth/sms-outbox', (_req, res) => {
  res.json({
    messages: smsOutbox.map(({ id, userId, maskedTo, provider, status, sentAt }) => ({
      id,
      userId,
      to: maskedTo,
      provider,
      status,
      sentAt
    }))
  });
});

// Serve built Vite frontend in production
const distDir = path.join(rootDir, 'dist');
if (fs.existsSync(distDir)) {
  app.use(express.static(distDir));
  app.get('*', (req, res) => {
    if (req.path.startsWith('/api/')) {
      return res.status(404).json({ error: 'API route not found' });
    }
    return res.sendFile(path.join(distDir, 'index.html'));
  });
}

app.listen(PORT, () => {
  console.log(`Techconz Nexora server running on port ${PORT}`);
});
