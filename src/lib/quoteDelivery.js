import { canFollowUpQuote, quoteFollowUpStage } from './quoteFollowUp';
import { customerQuoteCc } from './customerEmails';
import { fromDb } from '../store/db';
import {gptPricingBlock} from './lussoGptQuote';
import {isTestQuote} from './projectWorkspace';
/**
 * The one way a quote goes to a customer.
 *
 * Three screens can send a quote — the Quotes list, the quote detail page and
 * the builder's Save & Send — and each used to do its own thing. The list
 * marked quotes Sent without emailing anything at all, and the builder marked
 * them Sent before the email was attempted. Both left quotes sitting in
 * "Out — awaiting customer", counting down to expiry, that no customer had
 * ever received.
 *
 * So the order is the point of this module, and it is not negotiable:
 *
 *   1. check the customer can actually be emailed,
 *   2. send the email and wait for the provider to accept it,
 *   3. only then mark the quote Sent.
 *
 * Step 3 starts the expiry countdown and moves the quote out of Draft, so it
 * must never run for a quote that didn't go out. Anything that goes wrong
 * throws with a message that can be shown to the user as-is.
 */

import {
  getQuote, getCustomer, sendQuote, recordQuoteContact, getMessagePresets, addActivity,
  recordQuoteFollowUp, addQuoteActivity, isQuoteLive, publicQuoteUrl,
} from '../store/data';
import { sendQuoteEmail } from './email';
import {syncNow} from '../store/db';
import { supabase } from './supabase';
import { effectiveQuoteSmsTemplate, quoteSmsEndpoint, quoteSmsMobile, submitQuoteSms } from './quoteSms';

/**
 * Email a quote to its customer, then mark it Sent.
 *
 * @param {object|string} quoteOrId - the quote, or its id
 * @param {object}  [opts]
 * @param {string}  [opts.user]        - who is sending, for the audit trail
 * @returns {Promise<{quote: object, customer: object, unconfirmed?: boolean}>}
 * @throws {Error} with a user-facing message if the quote can't be sent
 */
const activeQuoteSends = new Set();
export async function deliverQuote(quoteOrId, options = {}) {
  const id = typeof quoteOrId === 'string' ? quoteOrId : quoteOrId?.id;
  if (activeQuoteSends.has(id)) throw new Error('This quote is already being sent.');
  activeQuoteSends.add(id);
  try {
    return await deliverQuoteOnce(quoteOrId, options);
  } finally {
    activeQuoteSends.delete(id);
  }
}

async function deliverQuoteOnce(quoteOrId, { user = 'Admin', delivery } = {}) {
  let quote = typeof quoteOrId === 'string' ? getQuote(quoteOrId) : quoteOrId;
  if (!quote) throw new Error('Quote not found.');
  if(isTestQuote(quote))throw new Error('This is a TEST draft. Test quotes cannot be sent to a customer.');

  const pricingIssue = gptPricingBlock(quote);
  if (pricingIssue) throw new Error(pricingIssue);

  // This path is also called outside the builder. Never email a provisional
  // device number or a link whose cloud save failed.
  const confirmation=await syncNow([{table:'quotes',record:quote}]);
  if(confirmation.errors.length)throw new Error(confirmation.errors.join('; '));
  quote=getQuote(quote.id);
  if(!quote)throw new Error('Could not confirm the saved quote. Nothing was sent.');
  const savedPricingIssue = gptPricingBlock(quote);
  if (savedPricingIssue) throw new Error(savedPricingIssue);

  if (delivery && (quote.status !== 'Draft' || quote.sentAt || quote.deletedAt)) {
    throw new Error('This quote is no longer an unsent draft. Refresh before continuing.');
  }
  const customer = getCustomer(quote.customerId);
  if (!customer?.email) {
    throw new Error(
      `${customer?.name || 'This customer'} has no email address on file. ` +
      'Add one to the customer record, then send the quote.'
    );
  }

  if (delivery && String(customer.email).trim() !== delivery.email) {
    throw new Error('The email address changed. Review the recipients and confirm again.');
  }
  if (delivery?.mobile && (quoteSmsMobile(customer) !== delivery.mobile || !quote.publicToken)) {
    throw new Error('The mobile number or quote link changed. Review the recipients and confirm again.');
  }

  const presets = getMessagePresets();
  const smsTemplate = delivery?.mobile ? effectiveQuoteSmsTemplate(presets.smsQuoteDelivery) : undefined;
  if (delivery?.mobile && delivery.smsTemplate !== undefined && delivery.smsTemplate !== smsTemplate) {
    throw new Error('The quote text preset changed. Reopen delivery to review the new wording before sending.');
  }

  // Throws on any provider failure — which is what keeps step 3 from running.
  const result = await sendQuoteEmail(quote, customer, presets.quoteEmailIntro);
  if (result?.contactEmail) recordQuoteContact(quote.id, result.contactEmail);

  const issued = sendQuote(quote.id, user);

  if (quote.jobId) {
    addActivity({
      jobId: quote.jobId,
      type: 'quote_sent',
      message: `Quote ${quote.quoteNumber} sent to ${customer.email}`,
      user,
    });
  }

  // `unconfirmed` means the mail service answered 2xx but not in a way that
  // confirms a send (see lib/email.js). The quote is marked Sent because the
  // request did go through, but the caller should say so rather than promise
  // the customer has it.
  let sms;
  if (delivery?.mobile) {
    sms = { status: 'skipped', reason: 'Email submission could not be confirmed.' };
    if (result?.id && !result.unconfirmed) {
      // Ensure the first-send expiry/status have reached the public quote
      // before giving the client a second path to open it.
      sms = { status: 'skipped', reason: 'The latest quote status could not be confirmed online.' };
      try {
        const published = issued && await syncNow([{ table: 'quotes', record: issued }]);
        const current = getQuote(quote.id);
        if (published && !published.errors.length && current && !current.deletedAt
          && current.publicToken === quote.publicToken) {
          const { data } = await supabase.auth.getSession();
          sms = await submitQuoteSms({
            request: fetch,
            endpoint: quoteSmsEndpoint(),
            accessToken: data?.session?.access_token,
            quote: issued, customer, mobile: delivery.mobile,
            template: smsTemplate,
            salesperson: user === 'Admin' ? issued.salesperson : user,
            link: publicQuoteUrl(issued, { origin: window.location.origin }),
          });
        }
      } catch {
        // Only preflight can throw; submitQuoteSms distinguishes failures
        // from ambiguous outcomes internally. Email is already issued.
      }
    }
  }

  return { quote: getQuote(quote.id) || quote, customer, unconfirmed: !!result?.unconfirmed, sms };
}

/**
 * Chase a quote the customer hasn't answered: the same quote, sent again.
 *
 * Follows the same order as deliverQuote and for the same reason — email
 * first, record second, so nothing is marked chased that didn't go out.
 *
 * What it deliberately does NOT do is call sendQuote(). That would set the
 * status back to 'Sent', throwing away the fact that the customer had opened
 * it, and it is the function that anchors the expiry. A follow-up moves no
 * deadline and changes nothing about where the customer's decision stands.
 *
 * @param {object|string} quoteOrId
 * @param {object}  [opts]
 * @param {string}  [opts.user]
 * @returns {Promise<{quote: object, customer: object, unconfirmed?: boolean}>}
 * @throws {Error} with a user-facing message
 */
export async function deliverQuoteFollowUp(quoteOrId, options = {}) {
  const id = typeof quoteOrId === 'string' ? quoteOrId : quoteOrId?.id;
  if (activeQuoteSends.has(id)) throw new Error('This quote is already being sent.');
  activeQuoteSends.add(id);
  try { return await deliverQuoteFollowUpOnce(id, options); }
  finally { activeQuoteSends.delete(id); }
}
async function deliverQuoteFollowUpOnce(id, { user = 'Admin', emailIntro, delivery } = {}) {
  if (!delivery || typeof emailIntro !== 'string' || !emailIntro.trim()) throw new Error('Review the follow-up message before sending.');
  const record = await supabase.from('quotes').select('*').eq('id', id).single();
  if (record.error || !record.data) throw new Error('Could not check the latest quote. Nothing was sent.');
  const quote = { ...getQuote(id), ...fromDb(record.data) };
  if (!quote) throw new Error('Quote not found.');
  if(isTestQuote(quote))throw new Error('This is a TEST draft. Test quotes cannot be sent to a customer.');

  // Only a quote that actually went out can be followed up — chasing a draft
  // would send the customer their first sight of it under a "following up"
  // subject line.
  if (!quote.sentAt) {
    throw new Error(`Quote ${quote.quoteNumber || ''} hasn't been sent yet, so there's nothing to follow up.`.trim());
  }

  if (!canFollowUpQuote(quote)) throw new Error('This quote is no longer awaiting a customer decision. Nothing was sent.');
  const latestStage = quoteFollowUpStage(quote);
  if ((latestStage === 'expired') !== (delivery.stage === 'expired')) throw new Error('The quote expiry changed. Close and reopen the preview before sending.');

  const customer = getCustomer(quote.customerId);
  if (!customer?.email) {
    throw new Error(
      `${customer?.name || 'This customer'} has no email address on file. ` +
      'Add one to the customer record, then send the follow-up.'
    );
  }

  if (customer.email !== delivery.email || JSON.stringify(customerQuoteCc(customer)) !== JSON.stringify(delivery.cc)) throw new Error('The recipients changed. Close and reopen the preview before sending.');
  const result = await sendQuoteEmail(quote, customer, emailIntro, { followUp: true });

  if (result?.contactEmail) recordQuoteContact(quote.id, result.contactEmail);
  recordQuoteFollowUp(quote.id, user);

  if (quote.jobId) {
    addActivity({
      jobId: quote.jobId,
      type: 'quote_followed_up',
      message: `Follow-up on quote ${quote.quoteNumber} sent to ${customer.email}`,
      user,
    });
  }

  return { quote: getQuote(quote.id) || quote, customer, unconfirmed: !!result?.unconfirmed };
}

/**
 * Send the customer their quote again, unchanged.
 *
 * This is the "I can't open it" call: the link got mangled in a forward, the
 * email went to spam, the customer deleted it. Nothing about the quote has
 * changed and nothing about it should — so this is neither of the two sends
 * above.
 *
 * Not deliverQuote(): that calls sendQuote(), which sets the status back to
 * 'Sent' and would throw away the fact that the customer had already opened it.
 *
 * Not deliverQuoteFollowUp(): that one is a chase. It writes lastFollowUpAt,
 * which the dashboard reads to decide who has been nudged and who is still
 * waiting, and it sends under the follow-up intro. Someone who rang up because
 * the page wouldn't load has not been chased, and the email they need is the
 * original one, not a "just following up".
 *
 * So: the same email, the same intro, and no lifecycle change at all. The only
 * trace is an activity entry, which is the honest record of what happened.
 *
 * The customer link must be live — an offline quote's link 404s, and sending
 * someone a dead link a second time is worse than not sending it.
 *
 * @param {object|string} quoteOrId
 * @param {object} [opts]
 * @param {string} [opts.user]
 * @returns {Promise<{quote: object, customer: object, unconfirmed?: boolean}>}
 * @throws {Error} with a user-facing message
 */
export async function resendQuote(quoteOrId, { user = 'Admin' } = {}) {
  const quote = typeof quoteOrId === 'string' ? getQuote(quoteOrId) : quoteOrId;
  if (!quote) throw new Error('Quote not found.');
  if(isTestQuote(quote))throw new Error('This is a TEST draft. Test quotes cannot be sent to a customer.');

  if (!quote.sentAt) {
    throw new Error(
      `Quote ${quote.quoteNumber || ''} hasn't been sent yet — use Send Quote to issue it.`.trim()
    );
  }

  if (!isQuoteLive(quote)) {
    throw new Error(
      `Quote ${quote.quoteNumber || ''} is offline, so its link won't open for the customer. `.trim() +
      'Make it live first, then resend.'
    );
  }

  const customer = getCustomer(quote.customerId);
  if (!customer?.email) {
    throw new Error(
      `${customer?.name || 'This customer'} has no email address on file. ` +
      'Add one to the customer record, then resend the quote.'
    );
  }

  const result = await sendQuoteEmail(quote, customer, getMessagePresets().quoteEmailIntro);
  if (result?.contactEmail) recordQuoteContact(quote.id, result.contactEmail);

  addQuoteActivity(quote.id, 'resent', `Quote resent to ${customer.email}`, user);

  if (quote.jobId) {
    addActivity({
      jobId: quote.jobId,
      type: 'quote_resent',
      message: `Quote ${quote.quoteNumber} resent to ${customer.email}`,
      user,
    });
  }

  return { quote: getQuote(quote.id) || quote, customer, unconfirmed: !!result?.unconfirmed };
}
