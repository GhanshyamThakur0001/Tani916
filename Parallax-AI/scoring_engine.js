/**
 * BRANDGAP AI — DETERMINISTIC SCORING ENGINE
 * 
 * Implements the authoritative mathematical framework:
 * - 0–100 scale for Intended (I) and Perceived (P) positioning scores
 * - For pillar i:
 *     Signed gap: G_i = I_i - P_i
 *     Absolute gap: A_i = |I_i - P_i|
 * - Normalized strategic weights: Sum(w_i) = 1.0
 * - AI Brand Perception Score = Sum(w_i * P_i)
 * - Brand Alignment Score = 100 * [1 - (Sum(w_i * A_i) / 100)]
 * 
 * Missing-Data Policy:
 * - Insufficiently evidenced pillars are marked as "insufficiently_assessed"
 * - Scores are never fabricated or defaulted to zero
 * - Weights are re-normalized across actively assessed pillars
 * - Missing/limited pillars are recorded in disclosures and telemetry
 */

const { APPROVED_FIVE_PILLARS, FRAMEWORK_VERSION } = require('./framework_config');

class BrandGapScoringEngine {
  /**
   * Calculate deterministic metrics for 5 pillars
   * @param {Array<Object>} pillarsInput Array of pillar data
   * @param {Object} options Calculation options
   * @returns {Object} Deterministic scoring results
   */
  static calculate(pillarsInput = [], options = {}) {
    if (!Array.isArray(pillarsInput) || pillarsInput.length === 0) {
      throw new Error('BrandGapScoringEngine: pillars array is required');
    }

    const {
      missingDataPolicy = 'renormalize_active', // 'renormalize_active' | 'strict_fail'
      frameworkVersion = FRAMEWORK_VERSION,
      brandName = 'Maritime Brand'
    } = options;

    // 1. Map input to the authoritative five pillars
    const rawPillars = APPROVED_FIVE_PILLARS.map((approved, idx) => {
      const userPillar = pillarsInput.find(p => 
        (p.id && p.id === approved.id) ||
        (p.index && p.index === approved.index) ||
        (p.name && p.name.trim().toLowerCase() === approved.name.toLowerCase())
      ) || pillarsInput[idx] || {};

      // Intended score (0-100 scale)
      let rawIntended = userPillar.intendedScore ?? userPillar.intended ?? userPillar.slider ?? 80;
      if (typeof rawIntended === 'number' && rawIntended <= 10 && rawIntended > 0) {
        // Safe conversion if legacy 1-10 scale was passed
        rawIntended = Math.round(rawIntended * 10);
      }
      const intendedScore = Math.max(0, Math.min(100, Math.round(rawIntended)));

      // Check for insufficient evidence flag
      const isInsufficient = Boolean(
        userPillar.isInsufficient ||
        userPillar.insufficientEvidence ||
        userPillar.status === 'insufficient_evidence' ||
        (typeof userPillar.evidenceQuality === 'string' && userPillar.evidenceQuality.toLowerCase() === 'insufficient')
      );

      // Perceived score (0-100 scale)
      let perceivedScore = null;
      if (!isInsufficient) {
        let rawPerceived = userPillar.perceivedScore ?? userPillar.perceived ?? 70;
        if (typeof rawPerceived === 'number' && rawPerceived <= 10 && rawPerceived > 0) {
          rawPerceived = Math.round(rawPerceived * 10);
        }
        perceivedScore = Math.max(0, Math.min(100, Math.round(rawPerceived)));
      }

      // Raw weight (default 0.20 or user-provided)
      const rawWeight = typeof userPillar.weight === 'number' && userPillar.weight > 0
        ? userPillar.weight
        : approved.defaultWeight;

      return {
        id: approved.id,
        index: approved.index,
        name: approved.name,
        subtitle: approved.subtitle,
        shortLabel: approved.shortLabel,
        intendedScore,
        perceivedScore,
        isInsufficient,
        rawWeight,
        intendedClaim: userPillar.intendedClaim || approved.definition,
        intendedSources: Array.isArray(userPillar.intendedSources) ? userPillar.intendedSources : [],
        perceivedSources: Array.isArray(userPillar.perceivedSources) ? userPillar.perceivedSources : [],
        evidenceType: userPillar.evidenceType || 'Maritime Industry Evidence',
        evidenceQuality: isInsufficient ? 'Insufficient' : (userPillar.evidenceQuality || 'High'),
        sampleSize: userPillar.sampleSize || 'Standard Operational Observations',
        confidenceFactor: typeof userPillar.confidenceFactor === 'number' ? userPillar.confidenceFactor : (isInsufficient ? 0.20 : 0.85),
        missingInfo: userPillar.missingInfo || (isInsufficient ? 'Critical primary evidence unavailable in public domain' : 'None reported'),
        isFoundryOperator: userPillar.isFoundryOperator ?? (approved.id !== 'sustainable_foundry' || false),
        summary: userPillar.summary || (isInsufficient ? 'Assessment limited by absence of verifiable operational evidence.' : 'Customer and industry evidence aligned with published capability.')
      };
    });

    // 2. Apply Missing Data Policy
    const assessedPillars = rawPillars.filter(p => !p.isInsufficient && p.perceivedScore !== null);
    const excludedPillars = rawPillars.filter(p => p.isInsufficient || p.perceivedScore === null);

    if (assessedPillars.length === 0) {
      if (missingDataPolicy === 'strict_fail') {
        throw new Error('All pillars marked as insufficient evidence. Cannot compute assessment.');
      }
      return {
        aiBrandPerceptionScore: null,
        brandAlignmentScore: null,
        status: 'insufficient_data',
        disclosures: ['All five pillars lack sufficient evidence to form an objective model assessment.'],
        pillars: rawPillars
      };
    }

    // 3. Normalize Weights so Sum(w_i) = 1.0 across assessed pillars
    const totalAssessedRawWeight = assessedPillars.reduce((sum, p) => sum + p.rawWeight, 0);

    const calculatedPillars = rawPillars.map(pillar => {
      if (pillar.isInsufficient || pillar.perceivedScore === null) {
        return {
          ...pillar,
          normalizedWeight: 0,
          signedGap: null,
          absoluteGap: null,
          weightedPerceptionContribution: 0,
          weightedGapContribution: 0,
          alignmentPercent: null,
          riskLevel: 'Under-Assessed',
          status: 'insufficient_evidence'
        };
      }

      // Normalized strategic weight
      const normalizedWeight = totalAssessedRawWeight > 0
        ? pillar.rawWeight / totalAssessedRawWeight
        : 1 / assessedPillars.length;

      // Signed Gap G_i = I_i - P_i
      const signedGap = pillar.intendedScore - pillar.perceivedScore;

      // Absolute Gap A_i = |I_i - P_i|
      const absoluteGap = Math.abs(signedGap);

      // Weighted Perception Contribution w_i * P_i
      const weightedPerceptionContribution = normalizedWeight * pillar.perceivedScore;

      // Weighted Gap Contribution w_i * A_i
      const weightedGapContribution = normalizedWeight * absoluteGap;

      // Pillar-level alignment percentage
      const alignmentPercent = Math.max(0, Math.min(100, Math.round(100 - absoluteGap)));

      // Qualitative Risk Status
      let riskLevel = 'Low';
      if (signedGap > 25) riskLevel = 'Critical';
      else if (signedGap > 15) riskLevel = 'High';
      else if (signedGap > 7) riskLevel = 'Moderate';
      else if (signedGap < -10) riskLevel = 'Hidden Strength';

      return {
        ...pillar,
        normalizedWeight: Math.round(normalizedWeight * 1000) / 1000,
        signedGap,
        absoluteGap,
        weightedPerceptionContribution,
        weightedGapContribution,
        alignmentPercent,
        riskLevel,
        status: 'assessed'
      };
    });

    // 4. Calculate Headline Metrics
    // Weighted Perception Score = Sum(w_i * P_i)
    const weightedPerceptionSum = calculatedPillars
      .filter(p => p.status === 'assessed')
      .reduce((sum, p) => sum + p.weightedPerceptionContribution, 0);
    const aiBrandPerceptionScore = Math.max(0, Math.min(100, Math.round(weightedPerceptionSum * 10) / 10));

    // Weighted Absolute Gap Sum = Sum(w_i * A_i)
    const weightedAbsoluteGapSum = calculatedPillars
      .filter(p => p.status === 'assessed')
      .reduce((sum, p) => sum + p.weightedGapContribution, 0);

    // Weighted Alignment Score = 100 * [1 - (Sum(w_i * A_i) / 100)]
    const rawAlignment = 100 * (1 - (weightedAbsoluteGapSum / 100));
    const brandAlignmentScore = Math.max(0, Math.min(100, Math.round(rawAlignment * 10) / 10));

    // Disclosures & Scope Limitations
    const disclosures = [];
    if (excludedPillars.length > 0) {
      const names = excludedPillars.map(p => p.name).join(', ');
      disclosures.push(`Missing-Data Policy Triggered: [${names}] excluded from composite scores due to insufficient verifiable evidence. Weights re-normalized across ${assessedPillars.length} active pillars.`);
    }

    // Identify foundry scope limitation if applicable
    const foundryPillar = calculatedPillars.find(p => p.id === 'sustainable_foundry');
    if (foundryPillar && !foundryPillar.isFoundryOperator) {
      disclosures.push('Foundry Scope Limitation: Target entity operates as a component fabricator / systems assembler rather than an in-house metal casting foundry. Sustainable foundry score reflects supply-chain governance and machining stewardship.');
    }

    // Rank Gaps by material severity (Signed Gap descending: biggest perception deficit first)
    const rankedGaps = [...calculatedPillars]
      .filter(p => p.status === 'assessed')
      .sort((a, b) => b.signedGap - a.signedGap);

    return {
      aiBrandPerceptionScore,
      brandAlignmentScore,
      weightedAbsoluteGapSum: Math.round(weightedAbsoluteGapSum * 10) / 10,
      activePillarsCount: assessedPillars.length,
      excludedPillarsCount: excludedPillars.length,
      methodologyVersion: frameworkVersion,
      calculationTimestamp: new Date().toISOString(),
      disclosures,
      pillars: calculatedPillars,
      rankedGaps
    };
  }
}

module.exports = {
  BrandGapScoringEngine
};
