const env = require('../config/env');

function fallbackExplanation(risk) {
  const reasons = risk.signals
    .filter(signal => signal.points > 0)
    .map(signal => signal.description);
  if (!reasons.length) reasons.push('No contributing risk signals were identified in the available data.');
  return {
    summary: `The borrower is classified as ${risk.riskCategory} with a risk score of ${risk.riskScore}. This is a deterministic risk estimate, not a lending decision.`,
    reasons,
    recommendedActions: risk.recommendedActions,
    dataLimitations: risk.dataLimitations || [],
    fallback: true
  };
}

async function explainRisk(risk) {
  if (!env.openai.apiKey) return fallbackExplanation(risk);
  try {
    const OpenAI = require('openai');
    const client = new OpenAI.default ? new OpenAI.default({ apiKey: env.openai.apiKey }) : new OpenAI({ apiKey: env.openai.apiKey });
    const prompt = `Use only the supplied JSON. Explain the risk without inventing facts. Do not calculate or change the score and do not make a lending decision. Return JSON with summary, reasons, recommendedActions, dataLimitations.\n\n${JSON.stringify(risk)}`;
    const response = await client.chat.completions.create({
      model: env.openai.model,
      messages: [
        { role: 'system', content: 'You are a transparent financial risk explanation assistant. Never invent evidence or make lending decisions.' },
        { role: 'user', content: prompt }
      ],
      response_format: { type: 'json_object' },
      temperature: 0.2
    });
    const content = response.choices?.[0]?.message?.content;
    if (!content) return fallbackExplanation(risk);
    const parsed = JSON.parse(content);
    return { ...parsed, fallback: false };
  } catch (error) {
    console.error('AI provider unavailable:', error?.name || 'UnknownProviderError');
    return fallbackExplanation(risk);
  }
}

async function chatWithBorrowerData({ question, borrower, loans, payments, transactions, risk }) {
  if (!env.openai.apiKey) {
    return {
      answer: 'The AI provider is unavailable. Based on the available verified data: ' +
        (risk.signals.filter(s => s.points > 0).map(s => s.description).join('; ') || 'No risk signals were identified') +
        '.',
      fallback: true
    };
  }
  try {
    const OpenAI = require('openai');
    const client = new OpenAI.default ? new OpenAI.default({ apiKey: env.openai.apiKey }) : new OpenAI({ apiKey: env.openai.apiKey });
    const context = { borrower, loans, recentPayments: payments, recentTransactions: transactions, risk };
    const response = await client.chat.completions.create({
      model: env.openai.model,
      messages: [
        { role: 'system', content: 'Answer only from the supplied context. If evidence is unavailable, state that clearly. Never invent data or make lending decisions.' },
        { role: 'user', content: `Question: ${question}\nVerified context: ${JSON.stringify(context)}` }
      ],
      temperature: 0.2
    });
    return { answer: response.choices?.[0]?.message?.content || 'The requested information is unavailable in the supplied data.', fallback: false };
  } catch (error) {
    console.error('AI provider unavailable:', error?.name || 'UnknownProviderError');
    return { answer: 'The AI provider is unavailable, and no unsupported answer can be generated.', fallback: true };
  }
}

module.exports = { explainRisk, chatWithBorrowerData, fallbackExplanation };
