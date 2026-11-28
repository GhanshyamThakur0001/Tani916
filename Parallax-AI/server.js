/**
 * BRANDGAP AI — SECURE BACKEND APPLICATION SERVER
 * Agentic AI Brand Perception Position Gap Map for Maritime Brands
 * 
 * Production-minded Node.js Express server providing:
 * - Secure server-side Google GenAI SDK integration
 * - Server-side environment variable security (never exposed to client)
 * - Health checks, rate limiting, request timeouts & controlled retries
 * - Token and latency telemetry
 * - Masked credential logging
 * - Graceful fallback to verified maritime presets
 */

require('dotenv').config({ path: '.env.local' });
require('dotenv').config(); // Fallback to .env

const express = require('express');
const cors = require('cors');
const path = require('path');
const fs = require('fs');

const { FRAMEWORK_VERSION, METHODOLOGY_DATE, APPROVED_FIVE_PILLARS, MARITIME_BRAND_PRESETS } = require('./framework_config');
const { BrandGapScoringEngine } = require('./scoring_engine');
const { MaritimeAIAgents } = require('./ai_agents');

const app = express();
const PORT = process.env.PORT || 3000;

// Security Middleware
app.use(cors());
app.use(express.json({ limit: '15mb' }));

// Mask helper for sensitive credentials in logs and telemetry
function maskApiKey(key) {
  if (!key || typeof key !== 'string') return 'NOT_CONFIGURED';
  if (key.length <= 8) return '********';
  return `${key.substring(0, 3)}...${key.substring(key.length - 4)}`;
}

// Request rate limiter & latency telemetry store
const rateLimitWindowMs = 60 * 1000;
const rateLimitMax = 60;
const requestBuckets = new Map();

function rateLimiter(req, res, next) {
  const ip = req.ip || req.connection.remoteAddress || '127.0.0.1';
  const now = Date.now();
  const bucket = requestBuckets.get(ip) || [];
  const recent = bucket.filter(t => now - t < rateLimitWindowMs);
  
  if (recent.length >= rateLimitMax) {
    return res.status(429).json({
      error: 'Rate limit exceeded. Please wait a minute before sending more analysis requests.'
    });
  }
  
  recent.push(now);
  requestBuckets.set(ip, recent);
  next();
}

app.use('/api/', rateLimiter);

// Instantiate AI Agents service
const agentsService = new MaritimeAIAgents({
  apiKey: process.env.GEMINI_API_KEY,
  model: process.env.GEMINI_MODEL || 'gemini-3.8-flash',
  fastModel: process.env.GEMINI_FAST_MODEL || 'gemini-3.1-flash-lite'
});

console.log(`[BrandGap AI] Initializing server on port ${PORT}...`);
console.log(`[BrandGap AI] Gemini Key Status: ${process.env.GEMINI_API_KEY ? 'CONFIGURED (' + maskApiKey(process.env.GEMINI_API_KEY) + ')' : 'MISSING'}`);
console.log(`[BrandGap AI] Primary Model: ${process.env.GEMINI_MODEL || 'gemini-3.8-flash'}`);
console.log(`[BrandGap AI] Fast Model: ${process.env.GEMINI_FAST_MODEL || 'gemini-3.1-flash-lite'}`);

/* ========================================================================
   REST API ENDPOINTS
   ======================================================================== */

/**
 * 1. API Health Check & Model Verification
 */
app.get('/api/health', async (req, res) => {
  const keyConfigured = Boolean(process.env.GEMINI_API_KEY);
  let liveConnectivity = 'untested';
  let latencyMs = null;
  let activeModel = process.env.GEMINI_MODEL || 'gemini-3.8-flash';

  if (keyConfigured && req.query.test === 'true') {
    try {
      const t0 = Date.now();
      const testResult = await agentsService.callGeminiWithFallback('Respond with JSON {"status": "healthy"}', {
        useFastModel: true,
        timeoutMs: 8000
      });
      latencyMs = Date.now() - t0;
      liveConnectivity = 'connected';
      activeModel = testResult.modelUsed;
    } catch (err) {
      liveConnectivity = `error: ${err.message}`;
    }
  }

  res.json({
    status: 'ok',
    frameworkVersion: FRAMEWORK_VERSION,
    methodologyDate: METHODOLOGY_DATE,
    apiKeyConfigured: keyConfigured,
    maskedApiKey: maskApiKey(process.env.GEMINI_API_KEY),
    primaryModel: process.env.GEMINI_MODEL || 'gemini-3.8-flash',
    fastModel: process.env.GEMINI_FAST_MODEL || 'gemini-3.1-flash-lite',
    liveConnectivity,
    latencyMs,
    approvedPillarsCount: APPROVED_FIVE_PILLARS.length,
    presetsAvailable: Object.keys(MARITIME_BRAND_PRESETS)
  });
});

/**
 * 2. Get Maritime Brand Presets
 */
app.get('/api/presets', (req, res) => {
  res.json({
    frameworkVersion: FRAMEWORK_VERSION,
    presets: MARITIME_BRAND_PRESETS
  });
});

/**
 * 3. Research & Intended Positioning Extraction (Agents 1 & 2)
 * Allows user to review and confirm intended claims before scoring
 */
app.post('/api/research', async (req, res) => {
  try {
    const { brandName, tagline, websiteUrl, industry, audience } = req.body;
    if (!brandName) {
      return res.status(400).json({ error: 'brandName is required' });
    }

    console.log(`[BrandGap AI] Researching target brand: "${brandName}"...`);
    const researchResult = await agentsService.executeResearchAndIntendedPositioning({
      brandName,
      tagline,
      websiteUrl,
      industry,
      audience
    });

    res.json({
      status: 'success',
      data: researchResult
    });
  } catch (err) {
    console.error(`[BrandGap AI] Research error:`, err.message);
    res.status(500).json({
      error: 'Failed to complete company research',
      details: err.message
    });
  }
});

/**
 * 4. Full Positioning Audit (Agents 3, 4, 5, 6)
 * Runs customer evidence analysis, deterministic scoring, and 3 recommendations
 */
app.post('/api/audit', async (req, res) => {
  try {
    const { brandName, tagline, websiteUrl, industry, audience, confirmedPillars, imageData } = req.body;

    if (!brandName) {
      return res.status(400).json({ error: 'brandName is required' });
    }

    console.log(`[BrandGap AI] Executing 5-pillar audit for "${brandName}"...`);

    // Prepare intended data
    const userConfirmed = {
      brandName,
      tagline,
      websiteUrl,
      industry,
      audience,
      pillars: confirmedPillars
    };

    // Agent 3 & 4: Customer Evidence Analysis & Five-Pillar Classification
    const evidenceData = await agentsService.executeCustomerEvidenceAnalysis({}, userConfirmed);

    // Agent 5: Deterministic Brand Gap Calculation & Validation
    const scoringResult = agentsService.executeGapCalculation(evidenceData, brandName);

    // Agent 6: Strategic Recommendations (3 prioritised actions)
    const recommendations = await agentsService.executeStrategicRecommendations(scoringResult, { brandName });

    res.json({
      status: 'success',
      brandInfo: {
        name: brandName,
        tagline: tagline || '',
        websiteUrl: websiteUrl || '',
        industry: industry || 'Maritime Propulsion & Sterngear'
      },
      methodologyVersion: FRAMEWORK_VERSION,
      assessmentDate: METHODOLOGY_DATE,
      scoring: scoringResult,
      recommendations,
      telemetry: {
        modelUsed: agentsService.primaryModel,
        lastLatencyMs: agentsService.telemetry.lastLatencyMs
      }
    });
  } catch (err) {
    console.error(`[BrandGap AI] Audit error:`, err.message);
    res.status(500).json({
      error: 'Audit execution failed',
      details: err.message
    });
  }
});

/**
 * 5. Generate Prioritised Recommendations (Agent 6 Standalone)
 */
app.post('/api/recommendations', async (req, res) => {
  try {
    const { scoring, brandInfo } = req.body;
    if (!scoring) {
      return res.status(400).json({ error: 'scoring object is required' });
    }

    const recommendations = await agentsService.executeStrategicRecommendations(scoring, brandInfo);
    res.json({
      status: 'success',
      recommendations
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

/**
 * 6. Generate Executive Markdown/PDF Report (Agent 7)
 */
app.post('/api/report', (req, res) => {
  try {
    const { auditData } = req.body;
    if (!auditData || !auditData.scoring) {
      return res.status(400).json({ error: 'auditData is required' });
    }

    const markdownReport = agentsService.generateExecutiveReport(auditData);
    res.json({
      status: 'success',
      reportMarkdown: markdownReport
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Serve frontend application
app.use(express.static(path.join(__dirname)));
app.use((req, res) => {
  res.sendFile(path.join(__dirname, 'index.html'));
});

// Start Server
if (require.main === module) {
  app.listen(PORT, () => {
    console.log(`\n========================================================`);
    console.log(` BRANDGAP AI SERVER RUNNING`);
    console.log(` URL: http://localhost:${PORT}`);
    console.log(` Methodology: ${FRAMEWORK_VERSION} (RSTP Framework)`);
    console.log(` 5 Approved Pillars: Active`);
    console.log(`========================================================\n`);
  });
}

module.exports = app;
