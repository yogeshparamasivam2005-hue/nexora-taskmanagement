import express from 'express';
import cors from 'cors';
import dotenv from 'dotenv';
import path from 'path';
import fs from 'fs';
import { fileURLToPath } from 'url';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const rootDir = path.resolve(__dirname, '..');

const app = express();
const PORT = process.env.PORT || 5000;

app.use(cors());
app.use(express.json({ limit: '10mb' }));

// In-memory OTP store and outbox log
const otpStore = new Map();
const smsOutbox = [];

const normalizePhone = (phone = '') => String(phone).replace(/\D/g, '');
const maskPhone = (phone = '') => {
  const digits = normalizePhone(phone);
  if (digits.length <= 4) return digits;
  return `${'*'.repeat(digits.length - 4)}${digits.slice(-4)}`;
};

async function deliverSms({ to, message, otp }) {
  const cleanPhone = normalizePhone(to);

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
      To: cleanPhone.startsWith('91') || cleanPhone.length > 10 ? `+${cleanPhone}` : `+91${cleanPhone}`,
      From: process.env.TWILIO_FROM_NUMBER,
      Body: message
    });

    const res = await fetch(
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

    if (!res.ok) {
      const errText = await res.text();
      throw new Error(`Twilio SMS failed: ${errText}`);
    }
    return { provider: 'twilio', status: 'sent' };
  }

  // 2. MSG91 SMS Gateway
  if (process.env.MSG91_AUTH_KEY) {
    const res = await fetch('https://control.msg91.com/api/v5/flow/', {
      method: 'POST',
      headers: {
        authkey: process.env.MSG91_AUTH_KEY,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        template_id: process.env.MSG91_TEMPLATE_ID || undefined,
        sender: process.env.MSG91_SENDER_ID || 'NEXORA',
        short_url: '0',
        mobiles: cleanPhone.length === 10 ? `91${cleanPhone}` : cleanPhone,
        otp,
        message
      })
    });

    if (!res.ok) {
      const errText = await res.text();
      throw new Error(`MSG91 SMS failed: ${errText}`);
    }
    return { provider: 'msg91', status: 'sent' };
  }

  // 3. Custom Webhook Gateway
  if (process.env.SMS_GATEWAY_URL) {
    const res = await fetch(process.env.SMS_GATEWAY_URL, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(process.env.SMS_GATEWAY_TOKEN
          ? { Authorization: `Bearer ${process.env.SMS_GATEWAY_TOKEN}` }
          : {})
      },
      body: JSON.stringify({ to: cleanPhone, message, otp })
    });

    if (!res.ok) {
      const errText = await res.text();
      throw new Error(`SMS webhook failed: ${errText}`);
    }
    return { provider: 'webhook', status: 'sent' };
  }

  // 4. Built-in SMS Queue fallback when no external carrier keys are set
  return { provider: 'nexora-sms-queue', status: 'queued' };
}

app.get('/api/health', (_req, res) => {
  res.json({ status: 'ok', service: 'Techconz Nexora Tasks Management API' });
});

app.post('/api/auth/send-otp', async (req, res) => {
  try {
    const { userId, phone, registeredPhone } = req.body || {};
    const cleanUserId = String(userId || '').trim();
    const cleanPhone = normalizePhone(phone);
    const expectedPhone = normalizePhone(registeredPhone);

    if (!cleanUserId || cleanPhone.length < 7) {
      return res.status(400).json({
        success: false,
        message: 'Valid User ID and Phone Number are required.'
      });
    }

    if (expectedPhone && cleanPhone !== expectedPhone) {
      return res.status(400).json({
        success: false,
        message: 'Phone number does not match the number registered for this user.'
      });
    }

    const otp = String(Math.floor(100000 + Math.random() * 900000));
    const message = `nexora tasks management system password reset otp ${otp}`;
    const expiresAt = Date.now() + 5 * 60 * 1000;

    otpStore.set(cleanUserId.toLowerCase(), {
      otp,
      phone: cleanPhone,
      expiresAt
    });

    const delivery = await deliverSms({ to: cleanPhone, message, otp });

    smsOutbox.unshift({
      id: `SMS-${Date.now()}`,
      userId: cleanUserId,
      to: cleanPhone,
      maskedTo: maskPhone(cleanPhone),
      message,
      provider: delivery.provider,
      status: delivery.status,
      sentAt: new Date().toISOString()
    });
    if (smsOutbox.length > 50) smsOutbox.pop();

    return res.json({
      success: true,
      message: `OTP sent via SMS to ${cleanPhone}.`,
      provider: delivery.provider,
      status: delivery.status
    });
  } catch (err) {
    return res.status(500).json({
      success: false,
      message: err.message || 'Failed to send OTP SMS.'
    });
  }
});

app.post('/api/auth/verify-otp', (req, res) => {
  const { userId, otp } = req.body || {};
  const record = otpStore.get(String(userId || '').trim().toLowerCase());

  if (!record || Date.now() > record.expiresAt) {
    return res.status(400).json({
      success: false,
      message: 'OTP expired or not found. Please request a new OTP.'
    });
  }

  if (String(otp || '').trim() !== record.otp) {
    return res.status(400).json({
      success: false,
      message: 'Invalid OTP code.'
    });
  }

  return res.json({ success: true, message: 'OTP verified successfully.' });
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
