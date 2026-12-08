// SPDX-License-Identifier: Apache-2.0
within CVDLab;
package Validation "Twin vs. Reality: replays of published measurements"

  model ValidateKinetics "Rein et al. 2024 growth rates: DFT prior and calibrated physics, scored on held-out temperatures"
    import D = CVDLab.Validation.Rein2024;
    constant Integer nQ = 5 "CVDLab.Learning.nQ (a literal: COMPILER-ISSUES #5)";
    parameter Real Tref = 1416 "Reference temperature of the fit coordinates [K]";
    parameter Integer itersCal = 400 "Adam iterations calibrating the physics";
    parameter Real lrCal = 0.02 "Calibration learning rate";
    parameter Real EvPrior = 1.51 "Monomer attachment barrier, zigzag edge, corrected free energy at 1370 K [eV] (DFT-trained ML potential: Rein et al. 2024, SI Table S3)";
    parameter Real EdetPrior = 1.87 "Monomer detachment barrier, same edge and source [eV]";
    parameter Real logRsPrior = 2 "Saturation ratio of the DFT prior: none (rs = 100, far above the data)";
    final parameter Real qPrior[nQ] = {log10(D.anchorRate/(D.anchorRatio - D.zeroGrowthRatio)), EvPrior, log10(D.zeroGrowthRatio), EdetPrior - EvPrior, logRsPrior}
      "DFT prior: DFT/ML-potential barriers; rate scale from one 1416 K point; equilibrium ratio from the text; no saturation";
    parameter Real qLower[nQ] = {-2, 0.2, -5, -2, -3};
    parameter Real qUpper[nQ] = {6, 4, 0, 3, 2};
    parameter Real logRsFixed = 0 "Ablation: if nonzero, hold log10 rs at this value (e.g. 3 = the linear law)";
    final parameter Real wCal[D.n] = D.calibration "Calibration targets";
    final parameter Real wHeld[D.n] = ones(D.n) - D.calibration "Held-out points";
    constant Integer nG = 16 "Curve samples per temperature";
    constant Real curveTemps[5] = {1368, 1399, 1416, 1433, 1456};
    final parameter Real curveT[5*nG] = {curveTemps[div(i - 1, nG) + 1] for i in 1:5*nG};
    final parameter Real curveRatio[5*nG] = {0.002*mod(i - 1, nG) for i in 1:5*nG};

    discrete Integer k(start = 0, fixed = true) "Iteration";
    discrete Real q[nQ](start = qPrior, each fixed = true) "Physics parameters being calibrated";
    discrete Real mq[nQ](each start = 0, each fixed = true);
    discrete Real vq[nQ](each start = 0, each fixed = true);
    discrete Real lossCal(start = 0, fixed = true) "Calibration chi-square";
    discrete Real gq[nQ](each start = 0, each fixed = true);

    Real vPrior[D.n] "DFT prior prediction [um/s]";
    Real vCal[D.n] "Calibrated prediction [um/s]";
    Real rmsPriorCal, rmsPriorHeld, rmsCalCal, rmsCalHeld "RMS error [um/s] on calibration / held-out points";
    Real curvePrior[5*nG], curveCal[5*nG] "Model curves on the plotting grid [um/s]";
    Real Ev "Calibrated growth activation energy [eV]";
    Real rs "Calibrated saturation ratio [-]";
    Real Eet "Calibrated etching activation energy Ev + Eeq [eV]";
    Real theta[CVDLab.Kinetics.nTheta] "Calibrated parameters in the twin's coordinates";
    Real wallClock(start = 0, fixed = true) "Iteration clock; a continuous state lets the compiled (not interpreted) session engine run this model";
  protected
    final parameter Real qLo[nQ] = {if j == 5 and logRsFixed <> 0 then logRsFixed else qLower[j] for j in 1:nQ};
    final parameter Real qHi[nQ] = {if j == 5 and logRsFixed <> 0 then logRsFixed else qUpper[j] for j in 1:nQ};
  equation
    when sample(0, 1) then
      k = pre(k) + 1;
      (lossCal, gq) = CVDLab.Learning.rateLoss(pre(q), D.T, D.ratio, D.rate, D.sigma, wCal, Tref);
      (q, mq, vq) = CVDLab.Learning.adamStep(pre(q), pre(mq), pre(vq), gq, qLo, qHi, k, if k <= itersCal then 1 else 0, lrCal);
    end when;
    vPrior = CVDLab.Learning.predictPhysics(D.T, D.ratio, qPrior, Tref);
    vCal = CVDLab.Learning.predictPhysics(D.T, D.ratio, q, Tref);
    rmsPriorCal = CVDLab.Learning.rmsError(vPrior, D.rate, wCal);
    rmsPriorHeld = CVDLab.Learning.rmsError(vPrior, D.rate, wHeld);
    rmsCalCal = CVDLab.Learning.rmsError(vCal, D.rate, wCal);
    rmsCalHeld = CVDLab.Learning.rmsError(vCal, D.rate, wHeld);
    curvePrior = CVDLab.Learning.predictPhysics(curveT, curveRatio, qPrior, Tref);
    curveCal = CVDLab.Learning.predictPhysics(curveT, curveRatio, q, Tref);
    Ev = q[2];
    Eet = q[2] + q[4];
    rs = 10^q[5];
    theta = CVDLab.Learning.toTheta(q, Tref, CVDLab.Kinetics.Parameters.prior);
    der(wallClock) = 1;
    annotation(experiment(StopTime = 400, Interval = 5), Documentation(info = "<html>
<p>Modeled on the ONR Tumblehome comparison in Ocean Web: replay the measured conditions, compare
the measured outputs, and keep calibration targets apart from held-out checks.</p>
<ul>
<li><b>DFT prior</b>: attachment and detachment barriers from the DFT-trained ML potential
(Rein SI Table S3). The rate scale comes from one measured point (1416 K, ratio 0.91e-2) and the
equilibrium ratio from the paper's text (0.27e-2). No saturation. No other fitting.</li>
<li><b>Calibrated</b>: the five physical parameters (two energies, two prefactors, the saturation ratio) fitted by Adam (time 1 to itersCal) on the
1368, 1416 and 1456 K data.</li>
</ul>
<p>1399 K and 1433 K are never seen by the fit. Simulation time counts iterations.</p></html>"));
  end ValidateKinetics;

  function liPredict "Domain size (equivalent-circle diameter) after each growth time at constant conditions [um]"
    input Real theta[CVDLab.Kinetics.nTheta];
    input Real T "[K]";
    input Real pCH4 "[Pa]";
    input Real pH2 "[Pa]";
    input Real t[:] "Growth times [min]";
    output Real d[size(t, 1)];
  protected
    Real vP, Jn, Nsat, X, N, r1, r2, r3, r4;
  algorithm
    (vP, Jn, Nsat, r1, r2, r3) := CVDLab.Design.growthRates(T, pCH4, pH2, theta, 0, 0, 0);
    for i in 1:size(t, 1) loop
      (X, N, r1, r2, r3, r4) := CVDLab.Design.growthRollout(vP, Jn, Nsat, t[i], 0, 0);
      d[i] := 2*sqrt((1 - exp(-X))*1e6/(CVDLab.pi*(N + 1e-9)));
    end for;
  end liPredict;

  function liLoss "Chi-square of domain size vs time and its pullback with respect to the edge-velocity, nucleation and saturation-density prefactors"
    input Real q[3] "{theta[1] log10 edge-velocity prefactor, theta[6] log10 nucleation prefactor, theta[9] log10 saturation-density prefactor}";
    input Real theta0[CVDLab.Kinetics.nTheta];
    input Real T "[K]";
    input Real pCH4 "[Pa]";
    input Real pH2 "[Pa]";
    input Real t[:] "[min]";
    input Real y[size(t, 1)] "Measured domain size [um]";
    input Real s[size(t, 1)] "[um]";
    input Real w[size(t, 1)];
    output Real L;
    output Real g[3];
  protected
    Real theta[CVDLab.Kinetics.nTheta], W, vP, Jn, Nsat, v, X, N, cov, d, e, db, Xb, Nb, vPb, Jnb, Nsatb, r1, r2, r3, r4;
  algorithm
    theta := theta0;
    theta[1] := q[1];
    theta[6] := q[2];
    theta[9] := q[3];
    (vP, Jn, Nsat, r1, r2, r3) := CVDLab.Design.growthRates(T, pCH4, pH2, theta, 0, 0, 0);
    v := CVDLab.Kinetics.edgeVelocity(T, pCH4, pH2, theta);
    W := max(sum(w), 1);
    L := 0;
    g := zeros(3);
    for i in 1:size(t, 1) loop
      (X, N, r1, r2, r3, r4) := CVDLab.Design.growthRollout(vP, Jn, Nsat, t[i], 0, 0);
      cov := 1 - exp(-X);
      d := 2*sqrt(cov*1e6/(CVDLab.pi*(N + 1e-9)));
      e := (d - y[i])/s[i];
      L := L + w[i]*e^2/W;
      // reverse: d -> (X, N) -> rollout -> (vP, Jn) -> (theta[1], theta[6])
      db := 2*w[i]*e/(s[i]*W);
      Xb := db*d/(2*max(cov, 1e-12))*exp(-X);
      Nb := -db*d/(2*(N + 1e-9));
      (r1, r2, vPb, Jnb, Nsatb, r3) := CVDLab.Design.growthRollout(vP, Jn, Nsat, t[i], Xb, Nb);
      g[1] := g[1] + vPb*CVDLab.Design.dsoftplus(v, 1e-4)*v*CVDLab.Learning.ln10;
      g[2] := g[2] + Jnb*Jn*CVDLab.Learning.ln10;
      g[3] := g[3] + Nsatb*Nsat*CVDLab.Learning.ln10;
    end for;
  end liLoss;

  function fdLiGradient "Central differences of liLoss"
    input Real q[3];
    input Real theta0[CVDLab.Kinetics.nTheta];
    input Real T;
    input Real pCH4;
    input Real pH2;
    input Real t[:];
    input Real y[size(t, 1)];
    input Real s[size(t, 1)];
    input Real w[size(t, 1)];
    input Real h = 1e-6;
    output Real g[3];
  protected
    Real Lp, Lm, unused[3];
  algorithm
    for j in 1:3 loop
      (Lp, unused) := liLoss({q[i] + (if i == j then h else 0) for i in 1:3}, theta0, T, pCH4, pH2, t, y, s, w);
      (Lm, unused) := liLoss({q[i] - (if i == j then h else 0) for i in 1:3}, theta0, T, pCH4, pH2, t, y, s, w);
      g[j] := (Lp - Lm)/(2*h);
    end for;
  end fdLiGradient;

  model ReplayLi2010 "Li et al. 2010 domain growth on solid Cu: experimental prior and calibrated, 0.7 sccm held out"
    import D = CVDLab.Validation.Li2010;
    parameter Real pH2 = 1.5 "H2 partial pressure [Pa]: not stated; the total-pressure bound (50 mTorr) allows up to 2.7 Pa";
    parameter Real theta0[CVDLab.Kinetics.nTheta] = CVDLab.Kinetics.Parameters.prior "Experimental prior";
    parameter Integer iters = 600 "Adam iterations";
    parameter Real lr = 0.05;
    parameter Real qStart[3] = {theta0[1] - 1.5, theta0[6] - 4, theta0[9] - 1} "Adam start: slower nucleation and lower density than the prior (from the prior itself Adam falls into a fully-covered-at-once basin)";
    final parameter Real wCal[D.n] = D.calibration;
    final parameter Real wHeld[D.n] = ones(D.n) - D.calibration;
    constant Integer nG = 32 "Curve samples";
    final parameter Real tGrid[nG] = {2.5*i for i in 1:nG} "[min]";
    final parameter Real qLo[3] = {theta0[1] - 3, theta0[6] - 6, theta0[9] - 4};
    final parameter Real qHi[3] = {theta0[1] + 3, theta0[6] + 6, theta0[9] + 4};

    discrete Integer k(start = 0, fixed = true);
    discrete Real q[3](start = qStart, each fixed = true) "{theta[1], theta[6], theta[9]} being calibrated";
    discrete Real mq[3](each start = 0, each fixed = true);
    discrete Real vq[3](each start = 0, each fixed = true);
    discrete Real gq[3](each start = 0, each fixed = true);
    discrete Real loss(start = 0, fixed = true);
    Real theta[CVDLab.Kinetics.nTheta] "Calibrated parameters (Li 2010, solid Cu)";
    Real dPrior[D.n], dCal[D.n] "Predicted domain size at the data times [um]";
    Real curvePrior[nG], curveCal[nG] "Predicted domain size on tGrid [um]; the same for both flows (isobaric P_CH4)";
    Real rmsPriorCal, rmsPriorHeld, rmsCalCal, rmsCalHeld "RMS error [um]";
    Real vEdge "Calibrated edge velocity at the Li conditions [um/min]";
    Real Nsat "Calibrated saturation density at the Li conditions [1/mm2]";
    Real wallClock(start = 0, fixed = true) "A continuous state so the compiled session engine runs this model";
  equation
    when sample(0, 1) then
      k = pre(k) + 1;
      (loss, gq) = liLoss(pre(q), theta0, D.T, D.pCH4, pH2, D.t, D.d, D.sigma, wCal);
      (q, mq, vq) = CVDLab.Learning.adamStep(pre(q), pre(mq), pre(vq), gq, qLo, qHi, k, if k <= iters then 1 else 0, lr);
    end when;
    theta = {if j == 1 then q[1] elseif j == 6 then q[2] elseif j == 9 then q[3] else theta0[j] for j in 1:CVDLab.Kinetics.nTheta};
    Nsat = CVDLab.Kinetics.saturationDensity(CVDLab.Validation.Li2010.T, CVDLab.Validation.Li2010.pCH4, pH2, theta);
    dPrior = liPredict(theta0, D.T, D.pCH4, pH2, D.t);
    dCal = liPredict(theta, D.T, D.pCH4, pH2, D.t);
    curvePrior = liPredict(theta0, D.T, D.pCH4, pH2, tGrid);
    curveCal = liPredict(theta, D.T, D.pCH4, pH2, tGrid);
    rmsPriorCal = CVDLab.Learning.rmsError(dPrior, D.d, wCal);
    rmsPriorHeld = CVDLab.Learning.rmsError(dPrior, D.d, wHeld);
    rmsCalCal = CVDLab.Learning.rmsError(dCal, D.d, wCal);
    rmsCalHeld = CVDLab.Learning.rmsError(dCal, D.d, wHeld);
    vEdge = CVDLab.Kinetics.edgeVelocity(D.T, D.pCH4, pH2, theta);
    der(wallClock) = 1;
    annotation(experiment(StopTime = 600, Interval = 5), Documentation(info = "<html>
<p>Solid Cu at low pressure: the twin's own regime. <code>Kinetics.GrapheneGrowth</code>'s moment
equations (the same march the recipe optimizer uses) predict the domain size after each growth
time at 1035 C and P_CH4 = 30 mTorr. Adam calibrates the edge-velocity, nucleation and saturation-density
prefactors on the 0.2 sccm series; 0.7 sccm is held out.</p>
<p>Li held P_CH4 fixed and changed only the CH4 flow. The kinetics see partial pressures, so they
predict the same curve for both flows: the held-out error measures the flow (supply) effect inside
the Cu enclosure, which the twin does not model. H2 is not stated; run this model across pH2 =
0.3-2.7 Pa (the total-pressure bound) for the band.</p></html>"));
  end ReplayLi2010;

  function fdRateGradient "Central-difference gradient of CVDLab.Learning.rateLoss"
    input Real q[CVDLab.Learning.nQ];
    input Real T[:];
    input Real r[size(T, 1)];
    input Real y[size(T, 1)];
    input Real s[size(T, 1)];
    input Real w[size(T, 1)];
    input Real Tref;
    input Real h = 1e-6;
    output Real g[CVDLab.Learning.nQ];
  protected
    Real qp[CVDLab.Learning.nQ], qm[CVDLab.Learning.nQ], Lp, Lm, unused[CVDLab.Learning.nQ];
  algorithm
    for j in 1:CVDLab.Learning.nQ loop
      qp := {q[i] + (if i == j then h else 0) for i in 1:CVDLab.Learning.nQ};
      qm := {q[i] - (if i == j then h else 0) for i in 1:CVDLab.Learning.nQ};
      (Lp, unused) := CVDLab.Learning.rateLoss(qp, T, r, y, s, w, Tref);
      (Lm, unused) := CVDLab.Learning.rateLoss(qm, T, r, y, s, w, Tref);
      g[j] := (Lp - Lm)/(2*h);
    end for;
  end fdRateGradient;

  function maxRelativeError "max |a - b| / max(|b|, floor)"
    input Real a[:];
    input Real b[size(a, 1)];
    input Real floor = 1e-6;
    output Real e;
  algorithm
    e := 0;
    for i in 1:size(a, 1) loop
      e := max(e, abs(a[i] - b[i])/max(abs(b[i]), floor));
    end for;
  end maxRelativeError;

  model GradientCheck "Every hand-written pullback against central differences"
    import D = CVDLab.Validation.Rein2024;
    parameter Real Tref = 1416;
    parameter Real q[CVDLab.Learning.nQ] = {2.1, 1.7, -2.5, 0.3, -1.6} "Test point (not an optimum; saturation active)";
    final parameter Real wAll[D.n] = fill(1, D.n);
    Real gRate[CVDLab.Learning.nQ], gRateFD[CVDLab.Learning.nQ];
    Real errRate "Max relative error of the rate-loss pullback";
    Real gRecipe[3], gRecipeFD[3];
    Real errRecipe "Max relative error of the recipe-objective pullback (through the growth rollout)";
    Real gLi[3], gLiFD[3];
    Real errLi "Max relative error of the Li 2010 domain-size loss pullback";
    Real L4;
    Real gMlp[242], gMlpFD[242], yMlp[2], JMlp[8], JMlpFD[8], LMlp "Surrogate network: weight gradient and input Jacobian (literal sizes: COMPILER-ISSUES #5)";
    Real errMlp "Max relative error of the network loss backprop";
    Real errMlpJacobian "Max relative error of the network input Jacobian";
    Real sizesAgree "1 if Surrogate.nP and nK*nP equal the literal sizes used at model scope and in src/mlp.js";
    Real L1, L3, cov3, d3;
    parameter Real uRecipe[3] = {1300, log10(0.3), 60} "Recipe test point: both penalties active";
  equation
    (L1, gRate) = CVDLab.Learning.rateLoss(q, D.T, D.ratio, D.rate, D.sigma, wAll, Tref);
    gRateFD = fdRateGradient(q, D.T, D.ratio, D.rate, D.sigma, wAll, Tref);
    errRate = maxRelativeError(gRate, gRateFD);
    (L3, gRecipe, cov3, d3) = CVDLab.Design.recipeObjective(uRecipe, 10, 0, 50, CVDLab.Kinetics.Parameters.prior, 0.99, 250);
    gRecipeFD = CVDLab.Design.fdRecipeGradient(uRecipe, 10, 0, 50, CVDLab.Kinetics.Parameters.prior, 0.99, 250);
    errRecipe = maxRelativeError(gRecipe, gRecipeFD);
    (L4, gLi) = liLoss({9.3, 14.0, -4.5}, CVDLab.Kinetics.Parameters.prior, CVDLab.Validation.Li2010.T, CVDLab.Validation.Li2010.pCH4, 1.5, CVDLab.Validation.Li2010.t, CVDLab.Validation.Li2010.d, CVDLab.Validation.Li2010.sigma, fill(1, CVDLab.Validation.Li2010.n));
    gLiFD = fdLiGradient({9.3, 14.0, -4.5}, CVDLab.Kinetics.Parameters.prior, CVDLab.Validation.Li2010.T, CVDLab.Validation.Li2010.pCH4, 1.5, CVDLab.Validation.Li2010.t, CVDLab.Validation.Li2010.d, CVDLab.Validation.Li2010.sigma, fill(1, CVDLab.Validation.Li2010.n));
    errLi = maxRelativeError(gLi, gLiFD);
    (LMlp, gMlp) = CVDLab.Surrogate.mlpLoss(CVDLab.Surrogate.testWeights(), {0.1, -0.5, 0.3, 0.9, -0.7, 0.2, -0.1, 0.4, 0.5, 0.5, -0.9, -0.2}, {0.3, -0.2, 1.1, 0.4, -0.5, 0.8}, {1, 0, 2});
    gMlpFD = CVDLab.Surrogate.fdMlpLoss(CVDLab.Surrogate.testWeights(), {0.1, -0.5, 0.3, 0.9, -0.7, 0.2, -0.1, 0.4, 0.5, 0.5, -0.9, -0.2}, {0.3, -0.2, 1.1, 0.4, -0.5, 0.8}, {1, 0, 2});
    errMlp = maxRelativeError(gMlp, gMlpFD);
    (yMlp, JMlp) = CVDLab.Surrogate.mlpInputGradient(CVDLab.Surrogate.testWeights(), {0.2, -0.3, 0.6, -0.1});
    JMlpFD = CVDLab.Surrogate.fdMlpJacobian(CVDLab.Surrogate.testWeights(), {0.2, -0.3, 0.6, -0.1});
    errMlpJacobian = maxRelativeError(JMlp, JMlpFD);
    sizesAgree = if CVDLab.Surrogate.nP == 242 and CVDLab.Surrogate.nK*CVDLab.Surrogate.nP == 1210 then 1 else 0;
    annotation(experiment(StopTime = 1, Interval = 1));
  end GradientCheck;

  model RolloutCheck "The optimizer's growth march against the continuous GrapheneGrowth model at the same constant conditions"
    parameter Real T = 1333.15 "[K]";
    parameter Real FCH4 = 0.2 "[sccm]";
    parameter Real FH2 = 10 "[sccm]";
    parameter Real P = 50 "[Pa]";
    parameter Real tG = 120 "Growth time [min]";
    final parameter Real pC = P*FCH4/(FCH4 + FH2);
    final parameter Real pH = P*FH2/(FCH4 + FH2);
    CVDLab.Kinetics.GrapheneGrowth growth(nS = 1);
    Real covMarch "Coverage from the march at tG";
    Real NMarch "Density from the march at tG [1/mm2]";
    Real vP, Jn, Nsat, XMarch;
  protected
    Real r1, r2, r3, r4, r5, r6, r7;
  equation
    growth.T[1] = T;
    growth.pCH4[1] = pC;
    growth.pH2[1] = pH;
    (vP, Jn, Nsat, r1, r2, r3) = CVDLab.Design.growthRates(T, pC, pH, growth.theta, 0, 0, 0);
    (XMarch, NMarch, r4, r5, r6, r7) = CVDLab.Design.growthRollout(vP, Jn, Nsat, tG, 0, 0);
    covMarch = 1 - exp(-XMarch);
    annotation(experiment(StopTime = 7200, Interval = 60));
  end RolloutCheck;

  annotation(Documentation(info = "<html><p>Twin vs. Reality. Data packages are generated from
the CSVs in data/ and carry their SHA-256.</p></html>"));
end Validation;
