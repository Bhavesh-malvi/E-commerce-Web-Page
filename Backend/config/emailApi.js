import SibApiV3Sdk from 'sib-api-v3-sdk';
import './env.js';

const defaultClient = SibApiV3Sdk.ApiClient.instance;
const apiKey = defaultClient.authentications['api-key'];
apiKey.apiKey = process.env.BREVO_KEY;

const apiInstance = new SibApiV3Sdk.TransactionalEmailsApi();

const escapeHtml = (str = "") =>
  String(str)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");

export const sendEmailApi = async ({ email, subject, message, html }) => {
    try {
        if (!process.env.BREVO_KEY || !process.env.EMAIL_USER) {
            return { success: false, error: new Error("Email service credentials not configured") };
        }

        const sendSmtpEmail = new SibApiV3Sdk.SendSmtpEmail();

        sendSmtpEmail.subject = subject;
        sendSmtpEmail.htmlContent = html || `<html><body><p>${escapeHtml(message)}</p></body></html>`;
        sendSmtpEmail.sender = { name: "E-Shop", email: process.env.EMAIL_USER };
        sendSmtpEmail.to = [{ email: email }];

        const data = await apiInstance.sendTransacEmail(sendSmtpEmail);
        return { success: true, data };
    } catch (error) {
        console.error('Brevo API Error:', {
            status: error.status,
            message: error.message,
            body: error.response?.body || error.response?.text
        });
        return { success: false, error };
    }
};
