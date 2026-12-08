// SPDX-License-Identifier: Apache-2.0
within CVDLab;
package Surrogate "A learned stand-in for the furnace twin: an ensemble of small networks trained on twin runs"
  constant Integer nIn = 4 "Inputs: growth T, log10 CH4, H2, growth time (normalized to [-1, 1])";
  constant Integer nH = 12 "Hidden units in each of the two hidden layers";
  constant Integer nOut = 2 "Outputs: logit(coverage)/4, (ln(domain um) - 4)/2";
  constant Integer nP = nH*nIn + nH + nH*nH + nH + nOut*nH + nOut "Weights per network, packed: W1, b1, W2, b2, W3, b3";
  constant Integer nK = 5 "Ensemble members";
  constant Integer oB1 = nH*nIn;
  constant Integer oW2 = oB1 + nH;
  constant Integer oB2 = oW2 + nH*nH;
  constant Integer oW3 = oB2 + nH;
  constant Integer oB3 = oW3 + nOut*nH;
  // nP = 242 and nK*nP = 1210 also appear as literals in TrainEnsemble, Design.OptimizeRecipeSurrogate,
  // src/mlp.js and src/active-learning.js; Validation.GradientCheck asserts they agree.

  function hash01 "Deterministic pseudo-random number in [0, 1) from two integers"
    input Integer a;
    input Integer b;
    output Real u;
  protected
    Real s;
  algorithm
    s := sin(12.9898*a + 78.233*b + 0.5)*43758.5453;
    u := s - floor(s);
  end hash01;

  function initWeights "Deterministic initialization of one member: uniform with variance 1/fan-in, member-specific"
    input Integer member;
    output Real w[nP];
  algorithm
    for j in 1:nP loop
      w[j] := (2*hash01(j, member) - 1)*sqrt(3/(if j <= oW2 then nIn elseif j <= oW3 then nH else nH));
    end for;
    for j in oB1 + 1:oW2 loop
      w[j] := 0;
    end for;
    for j in oB2 + 1:oW3 loop
      w[j] := 0;
    end for;
    for j in oB3 + 1:nP loop
      w[j] := 0;
    end for;
  end initWeights;

  function initEnsemble "All members' initial weights, stacked"
    output Real w[nK*nP];
  algorithm
    for m in 1:nK loop
      w[(m - 1)*nP + 1:m*nP] := initWeights(m);
    end for;
  end initEnsemble;

  function bootstrapWeights "Deterministic bootstrap counts (0, 1 or 2, mean 1) for member m; member 1 sees every point once"
    input Integer member;
    input Real use[:] "1 = point in the training set";
    output Real wt[size(use, 1)];
  protected
    Real u;
  algorithm
    for i in 1:size(use, 1) loop
      u := hash01(i, 1000 + member);
      wt[i] := use[i]*(if member == 1 then 1 elseif u < 1/3 then 0 elseif u < 2/3 then 1 else 2);
    end for;
  end bootstrapWeights;

  function mlp "Forward pass: two tanh hidden layers, linear output"
    input Real w[nP];
    input Real x[nIn];
    output Real y[nOut];
  protected
    Real a1[nH], a2[nH], s;
  algorithm
    for h in 1:nH loop
      s := w[oB1 + h];
      for i in 1:nIn loop
        s := s + w[(h - 1)*nIn + i]*x[i];
      end for;
      a1[h] := tanh(s);
    end for;
    for h in 1:nH loop
      s := w[oB2 + h];
      for i in 1:nH loop
        s := s + w[oW2 + (h - 1)*nH + i]*a1[i];
      end for;
      a2[h] := tanh(s);
    end for;
    for o in 1:nOut loop
      s := w[oB3 + o];
      for i in 1:nH loop
        s := s + w[oW3 + (o - 1)*nH + i]*a2[i];
      end for;
      y[o] := s;
    end for;
  end mlp;

  function mlpLoss "Weighted mean squared error + L2, and the reverse-mode pullback dL/dw"
    input Real w[nP];
    input Real X[:] "Inputs, nIn per point";
    input Real Y[:] "Targets, nOut per point";
    input Real wt[:] "Point weights (0 = not in the loss)";
    input Real lambda = 1e-4 "L2 penalty";
    output Real L;
    output Real g[nP];
  protected
    Real a1[nH], a2[nH], y[nOut], yb[nOut], a2b[nH], z2b[nH], a1b[nH], z1b[nH], s, W;
  algorithm
    W := max(sum(wt), 1e-12);
    L := 0;
    g := zeros(nP);
    for j in 1:nP loop
      L := L + lambda*w[j]^2;
      g[j] := 2*lambda*w[j];
    end for;
    for p in 1:size(wt, 1) loop
        // forward (points with weight 0 contribute nothing: gated by arithmetic, see COMPILER-ISSUES #2)
        for h in 1:nH loop
          s := w[oB1 + h];
          for i in 1:nIn loop
            s := s + w[(h - 1)*nIn + i]*X[(p - 1)*nIn + i];
          end for;
          a1[h] := tanh(s);
        end for;
        for h in 1:nH loop
          s := w[oB2 + h];
          for i in 1:nH loop
            s := s + w[oW2 + (h - 1)*nH + i]*a1[i];
          end for;
          a2[h] := tanh(s);
        end for;
        for o in 1:nOut loop
          s := w[oB3 + o];
          for i in 1:nH loop
            s := s + w[oW3 + (o - 1)*nH + i]*a2[i];
          end for;
          y[o] := s;
          L := L + wt[p]*(y[o] - Y[(p - 1)*nOut + o])^2/(W*nOut);
          yb[o] := 2*wt[p]*(y[o] - Y[(p - 1)*nOut + o])/(W*nOut);
        end for;
        // reverse
        a2b := zeros(nH);
        for o in 1:nOut loop
          g[oB3 + o] := g[oB3 + o] + yb[o];
          for i in 1:nH loop
            g[oW3 + (o - 1)*nH + i] := g[oW3 + (o - 1)*nH + i] + yb[o]*a2[i];
            a2b[i] := a2b[i] + yb[o]*w[oW3 + (o - 1)*nH + i];
          end for;
        end for;
        a1b := zeros(nH);
        for h in 1:nH loop
          z2b[h] := a2b[h]*(1 - a2[h]^2);
          g[oB2 + h] := g[oB2 + h] + z2b[h];
          for i in 1:nH loop
            g[oW2 + (h - 1)*nH + i] := g[oW2 + (h - 1)*nH + i] + z2b[h]*a1[i];
            a1b[i] := a1b[i] + z2b[h]*w[oW2 + (h - 1)*nH + i];
          end for;
        end for;
        for h in 1:nH loop
          z1b[h] := a1b[h]*(1 - a1[h]^2);
          g[oB1 + h] := g[oB1 + h] + z1b[h];
          for i in 1:nIn loop
            g[(h - 1)*nIn + i] := g[(h - 1)*nIn + i] + z1b[h]*X[(p - 1)*nIn + i];
          end for;
        end for;
    end for;
  end mlpLoss;

  function mlpInputGradient "Network output and its Jacobian with respect to the inputs (forward-mode through the layers)"
    input Real w[nP];
    input Real x[nIn];
    output Real y[nOut];
    output Real J[nOut*nIn] "dy[o]/dx[i] at (o - 1)*nIn + i";
  protected
    Real a1[nH], a2[nH], d1[nH*nIn], d2[nH*nIn], s;
  algorithm
    for h in 1:nH loop
      s := w[oB1 + h];
      for i in 1:nIn loop
        s := s + w[(h - 1)*nIn + i]*x[i];
      end for;
      a1[h] := tanh(s);
      for i in 1:nIn loop
        d1[(h - 1)*nIn + i] := (1 - a1[h]^2)*w[(h - 1)*nIn + i];
      end for;
    end for;
    for h in 1:nH loop
      s := w[oB2 + h];
      for i in 1:nH loop
        s := s + w[oW2 + (h - 1)*nH + i]*a1[i];
      end for;
      a2[h] := tanh(s);
      for j in 1:nIn loop
        s := 0;
        for i in 1:nH loop
          s := s + w[oW2 + (h - 1)*nH + i]*d1[(i - 1)*nIn + j];
        end for;
        d2[(h - 1)*nIn + j] := (1 - a2[h]^2)*s;
      end for;
    end for;
    for o in 1:nOut loop
      s := w[oB3 + o];
      for i in 1:nH loop
        s := s + w[oW3 + (o - 1)*nH + i]*a2[i];
      end for;
      y[o] := s;
      for j in 1:nIn loop
        s := 0;
        for i in 1:nH loop
          s := s + w[oW3 + (o - 1)*nH + i]*d2[(i - 1)*nIn + j];
        end for;
        J[(o - 1)*nIn + j] := s;
      end for;
    end for;
  end mlpInputGradient;

  function ensembleLoss "Every member's loss and gradient on its bootstrap sample"
    input Real w[nK*nP];
    input Real X[:];
    input Real Y[:];
    input Real use[:] "1 = training point";
    input Real lambda;
    output Real L[nK];
    output Real g[nK*nP];
  protected
    Real gm[nP];
  algorithm
    for m in 1:nK loop
      (L[m], gm) := mlpLoss(w[(m - 1)*nP + 1:m*nP], X, Y, bootstrapWeights(m, use), lambda);
      g[(m - 1)*nP + 1:m*nP] := gm;
    end for;
  end ensembleLoss;

  function ensemblePredict "Ensemble mean and standard deviation of the outputs (transformed scale)"
    input Real w[nK*nP];
    input Real x[nIn];
    output Real mean[nOut];
    output Real sd[nOut];
  protected
    Real y[nK*nOut], ym[nOut], s;
  algorithm
    for m in 1:nK loop
      ym := mlp(w[(m - 1)*nP + 1:m*nP], x);
      for o in 1:nOut loop
        y[(m - 1)*nOut + o] := ym[o];
      end for;
    end for;
    for o in 1:nOut loop
      s := 0;
      for m in 1:nK loop
        s := s + y[(m - 1)*nOut + o];
      end for;
      mean[o] := s/nK;
      s := 0;
      for m in 1:nK loop
        s := s + (y[(m - 1)*nOut + o] - mean[o])^2;
      end for;
      sd[o] := sqrt(s/(nK - 1));
    end for;
  end ensemblePredict;

  function coverageOf "Coverage from the network's first output"
    input Real y1;
    output Real cov;
  algorithm
    cov := 1/(1 + exp(-4*y1));
  end coverageOf;

  function domainOf "Domain diameter [um] from the network's second output"
    input Real y2;
    output Real d;
  algorithm
    d := exp(2*y2 + 4);
  end domainOf;

  function designObjective "The recipe-design objective of Design.recipeObjective on predicted coverage and domain size"
    input Real cov;
    input Real d "[um]";
    input Real tG "[min]";
    input Real covTarget;
    input Real dTarget;
    output Real L;
  protected
    Real X, Xt;
  algorithm
    X := -log(max(1 - cov, 1e-12));
    Xt := -log(1 - covTarget);
    L := tG/60 + (CVDLab.Kinetics.softplus(1 - X/Xt, 1e-3)/0.01)^2 + (CVDLab.Kinetics.softplus(1 - d/dTarget, 1e-3)/0.01)^2;
  end designObjective;

  function poolPoint "Normalized inputs of pool candidate c: the 4-D Halton point first + c - 1 (as src/surrogate-space.js)"
    input Integer c;
    input Integer first;
    output Real x[nIn];
  algorithm
    x := {2*CVDLab.Design.halton(first + c - 1, 2) - 1, 2*CVDLab.Design.halton(first + c - 1, 3) - 1,
          2*CVDLab.Design.halton(first + c - 1, 5) - 1, 2*CVDLab.Design.halton(first + c - 1, 7) - 1};
  end poolPoint;

  function acquire "Lower confidence bound of the log design objective over the candidate pool; returns the best unused candidate"
    input Real w[nK*nP];
    input Integer nPool;
    input Integer first "Halton index of candidate 1";
    input Real used[nPool] "1 = already run in the twin (skipped)";
    input Real kappa "Exploration weight";
    input Real covTarget;
    input Real dTarget;
    input Real tGlo;
    input Real tGhi;
    output Real best "Index of the chosen candidate";
    output Real score "Its lower confidence bound";
    output Real Lmean "Its mean predicted log objective";
  protected
    Real Lm[nK], x[nIn], y[nOut], mu, sd, lcb, take, tG;
  algorithm
    best := 0;
    score := 1e300;
    Lmean := 0;
    for c in 1:nPool loop
      x := poolPoint(c, first);
      tG := tGlo + (x[4] + 1)/2*(tGhi - tGlo);
      for m in 1:nK loop
        y := mlp(w[(m - 1)*nP + 1:m*nP], x);
        Lm[m] := log(designObjective(coverageOf(y[1]), domainOf(y[2]), tG, covTarget, dTarget));
      end for;
      mu := 0;
      for m in 1:nK loop
        mu := mu + Lm[m]/nK;
      end for;
      sd := 0;
      for m in 1:nK loop
        sd := sd + (Lm[m] - mu)^2/(nK - 1);
      end for;
      sd := sqrt(sd);
      lcb := mu - kappa*sd + 1e6*used[c];
      // if-expressions, not the arithmetic gate x + take*(y - x): with score starting at 1e300 that
      // gate cancels to exactly 0 for a positive lcb, and the first candidate would win
      take := if lcb < score then 1 else 0;
      best := if take > 0.5 then c else best;
      Lmean := if take > 0.5 then mu else Lmean;
      score := if take > 0.5 then lcb else score;
    end for;
  end acquire;

  function testWeights "Weights for the gradient check: member 3's initialization, perturbed so no layer is at zero"
    output Real w[nP];
  algorithm
    w := initWeights(3);
    for j in 1:nP loop
      w[j] := w[j] + 0.3*sin(0.37*j);
    end for;
  end testWeights;

  function fdMlpLoss "Central differences of mlpLoss with respect to the weights"
    input Real w[nP];
    input Real X[:];
    input Real Y[:];
    input Real wt[:];
    input Real h = 1e-6;
    output Real g[nP];
  protected
    Real Lp, Lm, u[nP];
  algorithm
    for j in 1:nP loop
      (Lp, u) := mlpLoss({w[i] + (if i == j then h else 0) for i in 1:nP}, X, Y, wt);
      (Lm, u) := mlpLoss({w[i] - (if i == j then h else 0) for i in 1:nP}, X, Y, wt);
      g[j] := (Lp - Lm)/(2*h);
    end for;
  end fdMlpLoss;

  function fdMlpJacobian "Central differences of mlp with respect to the inputs"
    input Real w[nP];
    input Real x[nIn];
    input Real h = 1e-6;
    output Real J[nOut*nIn];
  protected
    Real yp[nOut], ym[nOut];
  algorithm
    for i in 1:nIn loop
      yp := mlp(w, {x[q] + (if q == i then h else 0) for q in 1:nIn});
      ym := mlp(w, {x[q] - (if q == i then h else 0) for q in 1:nIn});
      for o in 1:nOut loop
        J[(o - 1)*nIn + i] := (yp[o] - ym[o])/(2*h);
      end for;
    end for;
  end fdMlpJacobian;

  function startWeights "Weights to train from: the initialization at the first step (or w0 for a warm start), the current weights after"
    input Integer k;
    input Real w[nK*nP];
    input Real w0[nK*nP];
    input Boolean warm;
    output Real ws[nK*nP];
  algorithm
    ws := if k > 1 then w elseif warm then w0 else initEnsemble();
  end startWeights;


  function surrogateObjective "Design objective on the ensemble-mean prediction, and its gradient with respect to the unit-box recipe z (through mlpInputGradient)"
    input Real w[nK*nP];
    input Real z[nIn] "Recipe in the unit box: T, log10 CH4, H2, growth time";
    input Real covTarget;
    input Real dTarget;
    input Real tGlo;
    input Real tGhi;
    output Real L;
    output Real g[nIn];
    output Real cov;
    output Real d;
  protected
    Real x[nIn], y[nOut], ym[nOut], J[nOut*nIn], Jm[nOut*nIn], tG, Xc, Xt, ec, ed, yb1, yb2;
  algorithm
    x := {2*z[i] - 1 for i in 1:nIn};
    y := zeros(nOut);
    J := zeros(nOut*nIn);
    for m in 1:nK loop
      (ym, Jm) := mlpInputGradient(w[(m - 1)*nP + 1:m*nP], x);
      y := y + ym/nK;
      J := J + Jm/nK;
    end for;
    tG := tGlo + z[4]*(tGhi - tGlo);
    cov := coverageOf(y[1]);
    d := domainOf(y[2]);
    Xc := log(1 + exp(4*y[1])) "-ln(1 - cov) for cov = sigmoid(4 y1)";
    Xt := -log(1 - covTarget);
    ec := CVDLab.Kinetics.softplus(1 - Xc/Xt, 1e-3)/0.01;
    ed := CVDLab.Kinetics.softplus(1 - d/dTarget, 1e-3)/0.01;
    L := tG/60 + ec^2 + ed^2;
    // reverse: L -> (y1, y2) -> x -> z
    yb1 := -2*ec*CVDLab.Design.dsoftplus(1 - Xc/Xt, 1e-3)/(0.01*Xt)*4*cov;
    yb2 := -2*ed*CVDLab.Design.dsoftplus(1 - d/dTarget, 1e-3)/(0.01*dTarget)*2*d;
    for i in 1:nIn loop
      g[i] := 2*(yb1*J[i] + yb2*J[nIn + i]);
    end for;
    g[4] := g[4] + (tGhi - tGlo)/60;
  end surrogateObjective;

  function ensemblePredictAll "Ensemble mean and spread at every point"
    input Real w[nK*nP];
    input Real X[:];
    output Real mean[nOut*div(size(X, 1), nIn)];
    output Real sd[nOut*div(size(X, 1), nIn)];
  protected
    Real mu[nOut], s[nOut];
  algorithm
    for p in 1:div(size(X, 1), nIn) loop
      (mu, s) := ensemblePredict(w, X[(p - 1)*nIn + 1:p*nIn]);
      for o in 1:nOut loop
        mean[(p - 1)*nOut + o] := mu[o];
        sd[(p - 1)*nOut + o] := s[o];
      end for;
    end for;
  end ensemblePredictAll;

  model TrainEnsemble "Train the ensemble on the stored twin runs with Adam, then predict every run (parity) and propose the next twin run"
    constant Integer nMax = 340 "Capacity: stored runs plus active-learning additions";
    constant Integer nW = 1210 "nK*nP (literal sizes at model scope: COMPILER-ISSUES #5)";
    constant Integer nPool = 2000 "Candidate recipes";
    parameter Real X[4*nMax] = TwinRuns.X "Normalized inputs (zero rows are unused)";
    parameter Real Y[2*nMax] = TwinRuns.Y "Transformed targets";
    parameter Real use[nMax] = TwinRuns.train "1 = training run";
    parameter Integer iters = 2000 "Adam iterations (chosen on a validation split: scripts/tune-surrogate.mjs)";
    parameter Real lr = 0.03;
    parameter Real lambda = 1e-5 "L2 penalty";
    parameter Integer poolFirst = 301 "Halton index of the first candidate (after the stored runs)";
    parameter Real kappa = 1.5 "Exploration weight of the lower confidence bound";
    parameter Real covTarget = 0.99;
    parameter Real dTarget = 200 "[um]";
    parameter Real tGlo = 2 "[min]";
    parameter Real tGhi = 240 "[min]";
    parameter Real lo[nW] = fill(-20, nW) "Weight bounds (literal: a parameter inside fill() costs 25 s of compile, COMPILER-ISSUES #11)";
    parameter Real hi[nW] = fill(20, nW);
    discrete Integer k(start = 0, fixed = true);
    discrete Real w[nW](each start = 0, each fixed = true) "Ensemble weights";
    discrete Real m[nW](each start = 0, each fixed = true);
    discrete Real v[nW](each start = 0, each fixed = true);
    discrete Real g[nW](each start = 0, each fixed = true);
    discrete Real L[5](each start = 0, each fixed = true) "Training loss of each member";
    discrete Real pred[2*nMax](each start = 0, each fixed = true) "Ensemble mean at every stored run (after training)";
    discrete Real spread[2*nMax](each start = 0, each fixed = true) "Ensemble spread at every stored run";
    discrete Real next(start = 0, fixed = true) "Pool index of the next twin run (after training)";
    discrete Real nextScore(start = 0, fixed = true) "Its lower confidence bound on log objective";
    discrete Real nextMean(start = 0, fixed = true) "Its mean predicted log objective";
    Real wallClock(start = 0, fixed = true) "A continuous state so the compiled session engine runs this model";
  equation
    when sample(0, 1) then
      k = pre(k) + 1;
      (L, g) = ensembleLoss(startWeights(k, pre(w), zeros(nW), false), X, Y, use, lambda);
      (w, m, v) = CVDLab.Learning.adamStep(startWeights(k, pre(w), zeros(nW), false), pre(m), pre(v), g, lo, hi, k, if k <= iters then 1 else 0, lr);
    end when;
    when time >= iters + 0.5 then
      (pred, spread) = ensemblePredictAll(w, X);
      (next, nextScore, nextMean) = acquire(w, nPool, poolFirst, zeros(nPool), kappa, covTarget, dTarget, tGlo, tGhi);
    end when;
    der(wallClock) = 1;
    annotation(experiment(StopTime = 2001, Interval = 10), Documentation(info = "<html>
<p>Simulation time counts Adam iterations. After the last one the model predicts every stored run
(for the parity plots) and scores the candidate pool with the lower confidence bound.</p></html>"));
  end TrainEnsemble;

  model ActiveLearningStep "One active-learning round: (re)train on all runs so far. Data enter as inputs, so one compiled session serves every round (set inputs, reset, advance). AcquireNext then picks the next twin run."
    constant Integer nMax = 340;
    constant Integer nW = 1210;
    constant Integer nPool = 2000;
    input Real X[4*nMax] = TwinRuns.X "Normalized inputs of every run so far";
    input Real Y[2*nMax] = TwinRuns.Y;
    input Real use[nMax] = TwinRuns.stored "1 = run in the training set";
    input Real w0[nW] = zeros(nW) "Warm-start weights (the previous round's)";
    input Real warm = 0 "1 = start from w0";
    input Real iters = 2000 "Adam iterations this round";
    parameter Real lr = 0.03;
    parameter Real lambda = 1e-5;
    parameter Real lo[nW] = fill(-20, nW);
    parameter Real hi[nW] = fill(20, nW);
    discrete Integer k(start = 0, fixed = true);
    discrete Real w[nW](each start = 0, each fixed = true);
    discrete Real m[nW](each start = 0, each fixed = true);
    discrete Real v[nW](each start = 0, each fixed = true);
    discrete Real g[nW](each start = 0, each fixed = true);
    discrete Real L[5](each start = 0, each fixed = true);
    Real wallClock(start = 0, fixed = true);
  equation
    when sample(1, 1) then
      k = pre(k) + 1;
      (L, g) = ensembleLoss(startWeights(k, pre(w), w0, warm > 0.5), X, Y, use, lambda);
      (w, m, v) = CVDLab.Learning.adamStep(startWeights(k, pre(w), w0, warm > 0.5), pre(m), pre(v), g, lo, hi, k, if k <= iters then 1 else 0, lr);
    end when;
    der(wallClock) = 1;
    annotation(experiment(StopTime = 2002, Interval = 10), Documentation(info = "<html><p>Updates start at t = 1, so inputs set after
<code>reset()</code> (which replays t = 0) are in place before the first step. Advance to iters + 2.
The acquisition is a separate model (AcquireNext): an event-triggered acquisition here did not always
fire after a reset when other sessions ran in between.</p></html>"));
  end ActiveLearningStep;

  model AcquireNext "Score the candidate pool with the ensemble's lower confidence bound and return the best unused candidate. No events: the acquisition is an ordinary equation, evaluated on every advance"
    constant Integer nW = 1210;
    constant Integer nPool = 2000;
    input Real w[nW] = zeros(nW) "Ensemble weights (from ActiveLearningStep)";
    input Real used[nPool] = zeros(nPool) "1 = candidate already run in the twin";
    parameter Integer poolFirst = 301 "Halton index of candidate 1 (after the stored runs)";
    parameter Real kappa = 1.5 "Exploration weight";
    parameter Real covTarget = 0.99;
    parameter Real dTarget = 200 "[um]";
    parameter Real tGlo = 2 "[min]";
    parameter Real tGhi = 240 "[min]";
    Real next "Pool index of the next twin run";
    Real nextScore "Its lower confidence bound on the log objective";
    Real nextMean "Its mean predicted log objective";
    Real wallClock(start = 0, fixed = true);
  equation
    (next, nextScore, nextMean) = acquire(w, nPool, poolFirst, used, kappa, covTarget, dTarget, tGlo, tGhi);
    der(wallClock) = 1;
    annotation(experiment(StopTime = 1, Interval = 1));
  end AcquireNext;

  annotation(Documentation(info = "<html>
<p>The furnace twin takes seconds per run; these networks take microseconds. Each member is a
4-12-12-2 tanh network whose weights are one packed vector; <code>mlpLoss</code> returns the loss
and its gradient by a hand-written reverse sweep, <code>mlpInputGradient</code> the Jacobian with
respect to the recipe. Five members trained on different bootstrap samples from different
initializations give a mean and a spread; <code>acquire</code> uses the spread to choose the next
twin run (lower confidence bound on the log design objective).</p></html>"));
end Surrogate;
