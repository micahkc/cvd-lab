// SPDX-License-Identifier: Apache-2.0
within CVDLab;
package Validation "Twin vs. Reality: replays of published measurements"

  model ValidateKinetics "Rein et al. 2024 growth rates: physics prior, calibrated and hybrid, scored on held-out temperatures"
    import D = CVDLab.Validation.Rein2024;
    constant Integer nW = 25 "CVDLab.Learning.nWeights";
    parameter Real Tref = 1416 "Reference temperature of the fit coordinates [K]";
    parameter Integer itersCal = 400 "Adam iterations calibrating the physics";
    parameter Integer itersHybrid = 1500 "Adam iterations training the residual network";
    parameter Real lrCal = 0.02 "Calibration learning rate";
    parameter Real lrHybrid = 0.01 "Residual-network learning rate";
    parameter Real lambda = 1e-3 "L2 penalty on network weights";
    parameter Real EvPrior = 1.51 "Monomer attachment barrier, zigzag edge, corrected free energy at 1370 K [eV] (DFT-trained ML potential: Rein et al. 2024, SI Table S3)";
    parameter Real EdetPrior = 1.87 "Monomer detachment barrier, same edge and source [eV]";
    final parameter Real qPrior[4] = {log10(D.anchorRate/(D.anchorRatio - D.zeroGrowthRatio)), EvPrior, log10(D.zeroGrowthRatio), EdetPrior - EvPrior}
      "Physics prior: DFT/ML-potential barriers; rate scale from one 1416 K point; equilibrium ratio from the text";
    parameter Real qLower[4] = {-2, 0.2, -5, -2};
    parameter Real qUpper[4] = {6, 4, 0, 3};
    parameter Real wBound = 20 "Box bound on every network weight";
    final parameter Real wCal[D.n] = D.calibration "Calibration targets";
    final parameter Real wHeld[D.n] = ones(D.n) - D.calibration "Held-out points";
    constant Integer nG = 16 "Curve samples per temperature";
    constant Real curveTemps[5] = {1368, 1399, 1416, 1433, 1456};
    final parameter Real curveT[5*nG] = {curveTemps[div(i - 1, nG) + 1] for i in 1:5*nG};
    final parameter Real curveRatio[5*nG] = {0.002*mod(i - 1, nG) for i in 1:5*nG};

    discrete Integer k(start = 0, fixed = true) "Iteration";
    discrete Real q[4](start = qPrior, each fixed = true) "Physics parameters being calibrated";
    discrete Real mq[4](each start = 0, each fixed = true);
    discrete Real vq[4](each start = 0, each fixed = true);
    discrete Real wN[nW](start = CVDLab.Learning.initialWeights(), each fixed = true) "Residual network weights";
    discrete Real mw[nW](each start = 0, each fixed = true);
    discrete Real vw[nW](each start = 0, each fixed = true);
    discrete Real lossCal(start = 0, fixed = true) "Calibration chi-square";
    discrete Real lossHybrid(start = 0, fixed = true) "Hybrid training loss";
    discrete Real gq[4](each start = 0, each fixed = true);
    discrete Real gw[nW](each start = 0, each fixed = true);

    Real vPrior[D.n] "Physics prior prediction [um/s]";
    Real vCal[D.n] "Calibrated prediction [um/s]";
    Real vHybrid[D.n] "Hybrid prediction [um/s]";
    Real rmsPriorCal, rmsPriorHeld, rmsCalCal, rmsCalHeld, rmsHybridCal, rmsHybridHeld "RMS error [um/s] on calibration / held-out points";
    Real curvePrior[5*nG], curveCal[5*nG], curveHybrid[5*nG] "Model curves on the plotting grid [um/s]";
    Real Ev "Calibrated growth activation energy [eV]";
    Real Eet "Calibrated etching activation energy Ev + Eeq [eV]";
    Real theta[CVDLab.Kinetics.nTheta] "Calibrated parameters in the twin's coordinates";
    Real wallClock(start = 0, fixed = true) "Iteration clock; a continuous state lets the compiled (not interpreted) session engine run this model";
  protected
    final parameter Real qLo[4] = qLower;
    final parameter Real wLo[nW] = fill(-wBound, nW);
    final parameter Real wHi[nW] = fill(wBound, nW);
  equation
    when sample(0, 1) then
      k = pre(k) + 1;
      (lossCal, gq) = CVDLab.Learning.rateLoss(pre(q), D.T, D.ratio, D.rate, D.sigma, wCal, Tref);
      (q, mq, vq) = CVDLab.Learning.adamStep(pre(q), pre(mq), pre(vq), gq, qLo, qUpper, k, if k <= itersCal then 1 else 0, lrCal);
      (lossHybrid, gw) = CVDLab.Learning.hybridLoss(pre(wN), pre(q), D.T, D.ratio, D.rate, D.sigma, wCal, Tref, lambda);
      (wN, mw, vw) = CVDLab.Learning.adamStep(pre(wN), pre(mw), pre(vw), gw, wLo, wHi, k - itersCal, if k > itersCal and k <= itersCal + itersHybrid then 1 else 0, lrHybrid);
    end when;
    vPrior = CVDLab.Learning.predictPhysics(D.T, D.ratio, qPrior, Tref);
    vCal = CVDLab.Learning.predictPhysics(D.T, D.ratio, q, Tref);
    vHybrid = CVDLab.Learning.predictHybrid(D.T, D.ratio, q, wN, Tref);
    rmsPriorCal = CVDLab.Learning.rmsError(vPrior, D.rate, wCal);
    rmsPriorHeld = CVDLab.Learning.rmsError(vPrior, D.rate, wHeld);
    rmsCalCal = CVDLab.Learning.rmsError(vCal, D.rate, wCal);
    rmsCalHeld = CVDLab.Learning.rmsError(vCal, D.rate, wHeld);
    rmsHybridCal = CVDLab.Learning.rmsError(vHybrid, D.rate, wCal);
    rmsHybridHeld = CVDLab.Learning.rmsError(vHybrid, D.rate, wHeld);
    curvePrior = CVDLab.Learning.predictPhysics(curveT, curveRatio, qPrior, Tref);
    curveCal = CVDLab.Learning.predictPhysics(curveT, curveRatio, q, Tref);
    curveHybrid = CVDLab.Learning.predictHybrid(curveT, curveRatio, q, wN, Tref);
    Ev = q[2];
    Eet = q[2] + q[4];
    theta = CVDLab.Learning.toTheta(q, Tref, CVDLab.Kinetics.Parameters.prior);
    der(wallClock) = 1;
    annotation(experiment(StopTime = 1900, Interval = 5), Documentation(info = "<html>
<p>Modeled on the ONR Tumblehome comparison in Ocean Web: replay the measured conditions, compare
the measured outputs, and keep calibration targets apart from held-out checks.</p>
<ul>
<li><b>Physics prior</b>: attachment and detachment barriers from the DFT-trained ML potential
(Rein SI Table S3). The rate scale comes from one measured point (1416 K, ratio 0.91e-2) and the
equilibrium ratio from the paper's text (0.27e-2). No other fitting.</li>
<li><b>Calibrated</b>: the four physical parameters fitted by Adam (time 1 to itersCal) on the
1368, 1416 and 1456 K data.</li>
<li><b>Hybrid</b>: calibrated physics plus a 6-unit residual network trained by Adam on the same
points (from itersCal on).</li>
</ul>
<p>1399 K and 1433 K are never seen by either fit. Simulation time counts iterations.</p></html>"));
  end ValidateKinetics;

  function fdRateGradient "Central-difference gradient of CVDLab.Learning.rateLoss"
    input Real q[4];
    input Real T[:];
    input Real r[size(T, 1)];
    input Real y[size(T, 1)];
    input Real s[size(T, 1)];
    input Real w[size(T, 1)];
    input Real Tref;
    input Real h = 1e-6;
    output Real g[4];
  protected
    Real qp[4], qm[4], Lp, Lm, unused[4];
  algorithm
    for j in 1:4 loop
      qp := {q[i] + (if i == j then h else 0) for i in 1:4};
      qm := {q[i] - (if i == j then h else 0) for i in 1:4};
      (Lp, unused) := CVDLab.Learning.rateLoss(qp, T, r, y, s, w, Tref);
      (Lm, unused) := CVDLab.Learning.rateLoss(qm, T, r, y, s, w, Tref);
      g[j] := (Lp - Lm)/(2*h);
    end for;
  end fdRateGradient;

  function fdHybridGradient "Central-difference gradient of CVDLab.Learning.hybridLoss"
    input Real wN[CVDLab.Learning.nWeights];
    input Real q[4];
    input Real T[:];
    input Real r[size(T, 1)];
    input Real y[size(T, 1)];
    input Real s[size(T, 1)];
    input Real w[size(T, 1)];
    input Real Tref;
    input Real h = 1e-6;
    output Real g[CVDLab.Learning.nWeights];
  protected
    Real wp[CVDLab.Learning.nWeights], wm[CVDLab.Learning.nWeights], Lp, Lm, unused[CVDLab.Learning.nWeights];
  algorithm
    for j in 1:CVDLab.Learning.nWeights loop
      wp := {wN[i] + (if i == j then h else 0) for i in 1:CVDLab.Learning.nWeights};
      wm := {wN[i] - (if i == j then h else 0) for i in 1:CVDLab.Learning.nWeights};
      (Lp, unused) := CVDLab.Learning.hybridLoss(wp, q, T, r, y, s, w, Tref);
      (Lm, unused) := CVDLab.Learning.hybridLoss(wm, q, T, r, y, s, w, Tref);
      g[j] := (Lp - Lm)/(2*h);
    end for;
  end fdHybridGradient;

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
    constant Integer nW = 25 "CVDLab.Learning.nWeights";
    parameter Real Tref = 1416;
    parameter Real q[4] = {2.1, 1.7, -2.5, 0.3} "Test point (not an optimum)";
    final parameter Real wN[nW] = {CVDLab.Learning.initialWeights()[i] + 0.2*sin(0.7*i) for i in 1:nW};
    final parameter Real wAll[D.n] = fill(1, D.n);
    Real gRate[4], gRateFD[4], gHybrid[nW], gHybridFD[nW];
    Real errRate "Max relative error of the rate-loss pullback";
    Real errHybrid "Max relative error of the hybrid-loss pullback";
    Real gRecipe[3], gRecipeFD[3];
    Real errRecipe "Max relative error of the recipe-objective pullback (through the growth rollout)";
    Real L1, L2, L3, cov3, d3;
    parameter Real uRecipe[3] = {1300, log10(0.3), 60} "Recipe test point: both penalties active";
  equation
    (L1, gRate) = CVDLab.Learning.rateLoss(q, D.T, D.ratio, D.rate, D.sigma, wAll, Tref);
    gRateFD = fdRateGradient(q, D.T, D.ratio, D.rate, D.sigma, wAll, Tref);
    (L2, gHybrid) = CVDLab.Learning.hybridLoss(wN, q, D.T, D.ratio, D.rate, D.sigma, wAll, Tref);
    gHybridFD = fdHybridGradient(wN, q, D.T, D.ratio, D.rate, D.sigma, wAll, Tref);
    errRate = maxRelativeError(gRate, gRateFD);
    errHybrid = maxRelativeError(gHybrid, gHybridFD);
    (L3, gRecipe, cov3, d3) = CVDLab.Design.recipeObjective(uRecipe, 10, 0, 50, CVDLab.Kinetics.Parameters.prior, 0.99, 250);
    gRecipeFD = CVDLab.Design.fdRecipeGradient(uRecipe, 10, 0, 50, CVDLab.Kinetics.Parameters.prior, 0.99, 250);
    errRecipe = maxRelativeError(gRecipe, gRecipeFD);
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
