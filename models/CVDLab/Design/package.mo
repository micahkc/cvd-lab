// SPDX-License-Identifier: Apache-2.0
within CVDLab;
package Design "Recipe optimization through the growth kinetics: objective, reverse-mode pullback and multistart Adam"
  constant Integer nSteps = 400 "Steps of the growth rollout";
  constant Real stepGrowth = 1.02 "Ratio of successive rollout steps: short steps while nucleation saturates, long ones while domains grow";
  constant Real ln10 = 2.302585092994046;
  constant Real areaScale = CVDLab.pi*1e-6 "Converts M2 [um2/mm2] to extended coverage";

  function dsoftplus "Derivative of Kinetics.softplus(z, w) with respect to z"
    input Real z;
    input Real w;
    output Real y;
  algorithm
    y := if z >= 0 then 1/(1 + exp(-z/w)) else exp(z/w)/(1 + exp(z/w));
  end dsoftplus;

  function stepFraction "Fraction of the growth time taken by rollout step k (geometric steps, summing to 1)"
    input Integer k;
    output Real c;
  algorithm
    c := (stepGrowth - 1)*stepGrowth^(k - 1)/(stepGrowth^nSteps - 1);
  end stepFraction;

  function growthRates "Constant-condition growth rates and their pullback"
    input Real T "Foil temperature [K]";
    input Real pCH4 "[Pa]";
    input Real pH2 "[Pa]";
    input Real theta[Kinetics.nTheta];
    input Real vPb "Adjoint of vP";
    input Real Jnb "Adjoint of Jn";
    input Real Nsatb "Adjoint of Nsat";
    output Real vP "Positive edge velocity [um/min]";
    output Real Jn "Nucleation rate on bare copper [1/(mm2 min)]";
    output Real Nsat "Saturation density [1/mm2]";
    output Real Tb;
    output Real pCH4b;
    output Real pH2b;
  protected
    Real kT, A, K, B, C, x, S, xs, v, z, g, vb, Ab, Kb, Bb, Cb, xb, gb, zb, Sb;
  algorithm
    // forward, identical to Kinetics.edgeVelocity, nucleationRate and saturationDensity
    kT := CVDLab.kB*T;
    A := 10^theta[1]*exp(-theta[2]/kT);
    K := 10^theta[3]*exp(-theta[4]/kT);
    B := 10^theta[6]*exp(-theta[7]/kT);
    C := 10^theta[9]*exp(theta[10]/kT);
    x := pCH4*pH2^(-theta[5]);
    xs := 10^theta[12];
    S := 1 + x/xs;
    v := A*(x - K)/S;
    vP := Kinetics.softplus(v, 1e-4);
    z := x/K - 1;
    g := Kinetics.softplus(z, 1e-3);
    Jn := B*g^theta[8];
    Nsat := C*g^theta[11];
    // reverse
    vb := vPb*dsoftplus(v, 1e-4);
    Ab := vb*(x - K)/S;
    Sb := -vb*A*(x - K)/S^2;
    xb := vb*A/S + Sb/xs;
    Kb := -vb*A/S;
    gb := Jnb*B*theta[8]*g^(theta[8] - 1) + Nsatb*C*theta[11]*g^(theta[11] - 1);
    Bb := Jnb*g^theta[8];
    Cb := Nsatb*g^theta[11];
    zb := gb*dsoftplus(z, 1e-3);
    xb := xb + zb/K;
    Kb := Kb - zb*x/K^2;
    Tb := (Ab*A*theta[2] + Kb*K*theta[4] + Bb*B*theta[7] - Cb*C*theta[10])/(CVDLab.kB*T^2);
    pCH4b := xb*x/pCH4;
    pH2b := -xb*theta[5]*x/pH2;
  end growthRates;

  function growthRollout "Extended coverage and domain density after a growth time at constant conditions, and the pullback"
    input Real vP "[um/min]";
    input Real Jn "[1/(mm2 min)]";
    input Real Nsat "[1/mm2]";
    input Real tG "Growth time [min]";
    input Real Xb "Adjoint of X";
    input Real Nb "Adjoint of N";
    output Real X "Extended coverage; coverage = 1 - exp(-X)";
    output Real N "Domain density [1/mm2]";
    output Real vPb;
    output Real Jnb;
    output Real Nsatb;
    output Real tGb;
  protected
    Real M0[nSteps + 1], M1[nSteps + 1], M2[nSteps + 1], Nk[nSteps + 1];
    Real c, dt, z, sN, Jt, E, b0, b1, b2, bN, n0, n1, n2, nN, Jtb, zb, dtb;
  algorithm
    // forward: the moment equations of Kinetics.GrapheneGrowth, explicit steps
    M0[1] := 0;
    M1[1] := 0;
    M2[1] := 0;
    Nk[1] := 0;
    for k in 1:nSteps loop
      c := stepFraction(k);
      dt := tG*c;
      z := 1 - Nk[k]/Nsat;
      sN := Kinetics.softplus(z, 1e-3);
      Jt := Jn*sN;
      E := exp(-areaScale*M2[k]);
      M0[k + 1] := M0[k] + dt*Jt;
      M1[k + 1] := M1[k] + dt*vP*M0[k];
      M2[k + 1] := M2[k] + 2*dt*vP*M1[k];
      Nk[k + 1] := Nk[k] + dt*Jt*E;
    end for;
    X := areaScale*M2[nSteps + 1];
    N := Nk[nSteps + 1];
    // reverse sweep over the stored trajectory
    b0 := 0;
    b1 := 0;
    b2 := Xb*areaScale;
    bN := Nb;
    vPb := 0;
    Jnb := 0;
    Nsatb := 0;
    tGb := 0;
    for k in nSteps:-1:1 loop
      c := stepFraction(k);
      dt := tG*c;
      z := 1 - Nk[k]/Nsat;
      sN := Kinetics.softplus(z, 1e-3);
      Jt := Jn*sN;
      E := exp(-areaScale*M2[k]);
      n0 := b0 + b1*dt*vP;
      n1 := b1 + 2*b2*dt*vP;
      n2 := b2 - bN*dt*Jt*areaScale*E;
      Jtb := b0*dt + bN*dt*E;
      Jnb := Jnb + Jtb*sN;
      zb := Jtb*Jn*dsoftplus(z, 1e-3);
      nN := bN - zb/Nsat;
      Nsatb := Nsatb + zb*Nk[k]/Nsat^2;
      vPb := vPb + b1*dt*M0[k] + 2*b2*dt*M1[k];
      dtb := b0*Jt + b1*vP*M0[k] + 2*b2*vP*M1[k] + bN*Jt*E;
      tGb := tGb + dtb*c;
      b0 := n0;
      b1 := n1;
      b2 := n2;
      bN := nN;
    end for;
  end growthRollout;

  function recipeObjective "Growth time plus coverage and domain-size penalties, with the gradient by reverse mode"
    input Real u[3] "{growth temperature [K], log10 CH4 flow [sccm], growth time [min]}";
    input Real FH2 "[sccm]";
    input Real FAr "[sccm]";
    input Real P "Tube pressure [Pa]";
    input Real theta[Kinetics.nTheta];
    input Real covTarget "Required coverage";
    input Real dTarget "Required domain diameter [um]";
    input Real tScale = 60 "Growth time that costs one unit [min]";
    output Real L;
    output Real g[3];
    output Real cov;
    output Real d "Domain diameter [um]";
  protected
    Real F, Ftot, pC, pH, vP, Jn, Nsat, N, X, Xt, ec, ed, Xb, db, Nb, vPb, Jnb, Nsatb, tGb, Tb, pCb, pHb, Fb, r1, r2, r3;
  algorithm
    F := 10^u[2];
    Ftot := F + FH2 + FAr;
    pC := P*F/Ftot;
    pH := P*FH2/Ftot;
    (vP, Jn, Nsat, r1, r2, r3) := growthRates(u[1], pC, pH, theta, 0, 0, 0);
    (X, N, r1, r2, r3, tGb) := growthRollout(vP, Jn, Nsat, u[3], 0, 0);
    cov := 1 - exp(-X);
    d := 2*sqrt(cov*1e6/(CVDLab.pi*(N + 1e-9)));
    Xt := -log(1 - covTarget);
    ec := Kinetics.softplus(1 - X/Xt, 1e-3)/0.01;
    ed := Kinetics.softplus(1 - d/dTarget, 1e-3)/0.01;
    L := u[3]/tScale + ec^2 + ed^2;
    // reverse
    db := -2*ed*dsoftplus(1 - d/dTarget, 1e-3)/(0.01*dTarget);
    Xb := -2*ec*dsoftplus(1 - X/Xt, 1e-3)/(0.01*Xt) + db*d/(2*max(cov, 1e-12))*exp(-X);
    Nb := -db*d/(2*(N + 1e-9));
    (r1, r2, vPb, Jnb, Nsatb, tGb) := growthRollout(vP, Jn, Nsat, u[3], Xb, Nb);
    (r1, r2, r3, Tb, pCb, pHb) := growthRates(u[1], pC, pH, theta, vPb, Jnb, Nsatb);
    Fb := pCb*P*(Ftot - F)/Ftot^2 - pHb*P*FH2/Ftot^2;
    g := {Tb, Fb*F*ln10, tGb + 1/tScale};
  end recipeObjective;

  function multistartObjective "recipeObjective for every start, in unit-box coordinates z (u = lo + z (hi - lo))"
    input Real z[:] "Stacked starts, 3 per start";
    input Real lo[3];
    input Real hi[3];
    input Real FH2;
    input Real FAr;
    input Real P;
    input Real theta[Kinetics.nTheta];
    input Real covTarget;
    input Real dTarget;
    output Real L[div(size(z, 1), 3)];
    output Real g[size(z, 1)];
    output Real cov[div(size(z, 1), 3)];
    output Real d[div(size(z, 1), 3)];
  protected
    Real u[3], gu[3];
  algorithm
    for s in 1:div(size(z, 1), 3) loop
      u := {lo[1] + z[3*s - 2]*(hi[1] - lo[1]), lo[2] + z[3*s - 1]*(hi[2] - lo[2]), lo[3] + z[3*s]*(hi[3] - lo[3])};
      (L[s], gu, cov[s], d[s]) := recipeObjective(u, FH2, FAr, P, theta, covTarget, dTarget);
      g[3*s - 2] := gu[1]*(hi[1] - lo[1]);
      g[3*s - 1] := gu[2]*(hi[2] - lo[2]);
      g[3*s] := gu[3]*(hi[3] - lo[3]);
    end for;
  end multistartObjective;

  function halton "Radical inverse of i in the given base (Halton sequence)"
    input Integer i;
    input Integer base;
    output Real h;
  protected
    Real n, f;
  algorithm
    h := 0;
    n := i;
    f := 1;
    for j in 1:12 loop
      f := f/base;
      h := h + f*(n - base*floor(n/base));
      n := floor(n/base);
    end for;
  end halton;

  function haltonStarts "Starting points in the unit box: Halton bases 2, 3, 5, kept off the faces"
    input Integer nStarts;
    output Real z[3*nStarts];
  algorithm
    for s in 1:nStarts loop
      z[3*s - 2] := 0.05 + 0.9*halton(s, 2);
      z[3*s - 1] := 0.05 + 0.9*halton(s, 3);
      z[3*s] := 0.05 + 0.9*halton(s, 5);
    end for;
  end haltonStarts;

  function pickBest "The start with the lowest objective"
    input Real L[:];
    input Real z[3*size(L, 1)];
    input Real cov[size(L, 1)];
    input Real d[size(L, 1)];
    input Real lo[3];
    input Real hi[3];
    output Real Lbest;
    output Real u[3];
    output Real covBest;
    output Real dBest;
    output Real best "Index of the best start";
  protected
    Real take;
  algorithm
    Lbest := L[1];
    best := 1;
    u := {lo[j] + z[j]*(hi[j] - lo[j]) for j in 1:3};
    covBest := cov[1];
    dBest := d[1];
    for s in 2:size(L, 1) loop
      take := if L[s] < Lbest then 1 else 0;
      Lbest := Lbest + take*(L[s] - Lbest);
      best := best + take*(s - best);
      covBest := covBest + take*(cov[s] - covBest);
      dBest := dBest + take*(d[s] - dBest);
      u := {u[j] + take*(lo[j] + z[3*s - 3 + j]*(hi[j] - lo[j]) - u[j]) for j in 1:3};
    end for;
  end pickBest;

  function fdRecipeGradient "Central differences of recipeObjective"
    input Real u[3];
    input Real FH2;
    input Real FAr;
    input Real P;
    input Real theta[Kinetics.nTheta];
    input Real covTarget;
    input Real dTarget;
    input Real h[3] = {1e-3, 1e-6, 1e-4};
    output Real g[3];
  protected
    Real up[3], um[3], Lp, Lm, r1[3], r2, r3;
  algorithm
    for j in 1:3 loop
      up := {u[i] + (if i == j then h[i] else 0) for i in 1:3};
      um := {u[i] - (if i == j then h[i] else 0) for i in 1:3};
      (Lp, r1, r2, r3) := recipeObjective(up, FH2, FAr, P, theta, covTarget, dTarget);
      (Lm, r1, r2, r3) := recipeObjective(um, FH2, FAr, P, theta, covTarget, dTarget);
      g[j] := (Lp - Lm)/(2*h[j]);
    end for;
  end fdRecipeGradient;

  model OptimizeRecipe "Shortest growth that reaches a coverage and domain-size target: reverse-mode gradients, Adam, Halton multistart"
    constant Integer nStarts = 8;
    parameter Real covTarget = 0.99 "Required coverage";
    parameter Real dTarget = 200 "Required mean domain diameter [um]";
    parameter Real Tmin = 1223.15 "Lowest growth temperature [K] (950 C)";
    parameter Real Tmax = 1333.15 "Highest growth temperature [K] (1060 C; copper melts at 1358 K)";
    parameter Real FCH4min = 0.05 "Lowest CH4 flow [sccm] (0.5 % of the MFC's full scale)";
    parameter Real FCH4max = 10 "Highest CH4 flow [sccm] (MFC full scale)";
    parameter Real tGmin = 2 "Shortest growth [min]";
    parameter Real tGmax = 240 "Longest growth [min]";
    parameter Real FH2 = 10 "H2 during growth [sccm] (held fixed)";
    parameter Real FAr = 0 "[sccm] (held fixed)";
    parameter Real P = 50 "Tube pressure [Pa] (held fixed)";
    parameter Real theta[Kinetics.nTheta] = Kinetics.Parameters.prior "Kinetic parameters";
    parameter Integer iters = 1500 "Adam iterations";
    parameter Real lr = 0.02 "Learning rate in unit-box coordinates";
    final parameter Real lo[3] = {Tmin, log10(FCH4min), tGmin};
    final parameter Real hi[3] = {Tmax, log10(FCH4max), tGmax};
    final parameter Real z0[3*nStarts] = haltonStarts(nStarts);

    discrete Integer k(start = 0, fixed = true) "Iteration";
    discrete Real z[3*nStarts](start = z0, each fixed = true) "Every start's recipe in unit-box coordinates";
    discrete Real m[3*nStarts](each start = 0, each fixed = true);
    discrete Real v[3*nStarts](each start = 0, each fixed = true);
    discrete Real g[3*nStarts](each start = 0, each fixed = true);
    discrete Real L[nStarts](each start = 0, each fixed = true) "Objective of each start";
    discrete Real cov[nStarts](each start = 0, each fixed = true) "Predicted coverage of each start";
    discrete Real d[nStarts](each start = 0, each fixed = true) "Predicted domain diameter of each start [um]";
    Real Lbest "Lowest objective";
    Real uBest[3] "Best recipe {T [K], log10 CH4 [sccm], time [min]}";
    Real covBest "Predicted coverage of the best recipe";
    Real dBest "Predicted domain diameter of the best recipe [um]";
    Real best "Index of the best start";
    Real Tgrowth "Best growth temperature [K]";
    Real FCH4 "Best CH4 flow [sccm]";
    Real tGrowth "Best growth time [min]";
    Real wallClock(start = 0, fixed = true) "A continuous state so the compiled session engine runs this model";
  protected
    final parameter Real zLo[3*nStarts] = zeros(3*nStarts);
    final parameter Real zHi[3*nStarts] = ones(3*nStarts);
  equation
    when sample(0, 1) then
      k = pre(k) + 1;
      (L, g, cov, d) = multistartObjective(pre(z), lo, hi, FH2, FAr, P, theta, covTarget, dTarget);
      (z, m, v) = CVDLab.Learning.adamStep(pre(z), pre(m), pre(v), g, zLo, zHi, k, if k <= iters then 1 else 0, lr);
    end when;
    (Lbest, uBest, covBest, dBest, best) = pickBest(L, pre(z), cov, d, lo, hi);
    Tgrowth = uBest[1];
    FCH4 = 10^uBest[2];
    tGrowth = uBest[3];
    der(wallClock) = 1;
    annotation(experiment(StopTime = 1500, Interval = 5), Documentation(info = "<html>
<p>Finds the shortest growth (temperature, CH4 flow, time) whose predicted coverage and mean
domain diameter meet the targets, with H2 flow and pressure held at the recipe's values.</p>
<ul>
<li>The objective is growth time (one unit per hour) plus squared softplus penalties that cost one
unit for a 1 % shortfall in extended coverage -ln(1 - coverage) (which stays well scaled near full
coverage) or in domain size. The optimum
can sit a few hundredths of a percent short of a target.</li>
<li>Prediction: the moment equations of <code>Kinetics.GrapheneGrowth</code> marched over the
growth time at constant conditions, with the foil at the setpoint and the partial pressures of
the feed. <code>Validation.RolloutCheck</code> compares the march with the continuous model.</li>
<li>Gradient: a hand-written reverse sweep over the stored trajectory, checked against central
differences in <code>Validation.GradientCheck</code>.</li>
<li>Eight Halton starts run Adam at once in unit-box coordinates; simulation time counts
iterations. The best start is reported.</li>
</ul>
<p>Run the furnace with the result to check it in the full twin (ramp, anneal, zone control,
gas transport and the foil's actual temperature).</p></html>"));
  end OptimizeRecipe;

  function multistartSurrogate "surrogateObjective for every start, stacked 4 per start"
    input Real w[Surrogate.nK*Surrogate.nP];
    input Real z[:];
    input Real covTarget;
    input Real dTarget;
    input Real tGlo;
    input Real tGhi;
    output Real L[div(size(z, 1), 4)];
    output Real g[size(z, 1)];
    output Real cov[div(size(z, 1), 4)];
    output Real d[div(size(z, 1), 4)];
  protected
    Real gs[4];
  algorithm
    for s in 1:div(size(z, 1), 4) loop
      (L[s], gs, cov[s], d[s]) := Surrogate.surrogateObjective(w, z[4*s - 3:4*s], covTarget, dTarget, tGlo, tGhi);
      g[4*s - 3:4*s] := gs;
    end for;
  end multistartSurrogate;

  function haltonStarts4 "Starting points in the 4-D unit box: Halton bases 2, 3, 5, 7, kept off the faces"
    input Integer nStarts;
    output Real z[4*nStarts];
  algorithm
    for s in 1:nStarts loop
      z[4*s - 3] := 0.05 + 0.9*halton(s, 2);
      z[4*s - 2] := 0.05 + 0.9*halton(s, 3);
      z[4*s - 1] := 0.05 + 0.9*halton(s, 5);
      z[4*s] := 0.05 + 0.9*halton(s, 7);
    end for;
  end haltonStarts4;

  function pickBest4 "The start with the lowest objective (4-D recipes)"
    input Real L[:];
    input Real z[4*size(L, 1)];
    input Real cov[size(L, 1)];
    input Real d[size(L, 1)];
    output Real Lbest;
    output Real zBest[4];
    output Real covBest;
    output Real dBest;
  protected
    Real take;
  algorithm
    Lbest := L[1];
    zBest := z[1:4];
    covBest := cov[1];
    dBest := d[1];
    for s in 2:size(L, 1) loop
      take := if L[s] < Lbest then 1 else 0;
      Lbest := Lbest + take*(L[s] - Lbest);
      covBest := covBest + take*(cov[s] - covBest);
      dBest := dBest + take*(d[s] - dBest);
      zBest := {zBest[j] + take*(z[4*s - 4 + j] - zBest[j]) for j in 1:4};
    end for;
  end pickBest4;

  model OptimizeRecipeSurrogate "Shortest growth on the learned surrogate: gradients through the networks (mlpInputGradient), Adam, Halton multistart"
    constant Integer nStarts = 8;
    constant Integer nW = 1210 "Surrogate.nK*Surrogate.nP (a literal: COMPILER-ISSUES #5)";
    parameter Real w[nW] = zeros(nW) "Trained ensemble weights (from Surrogate.TrainEnsemble; pass them in)";
    parameter Real covTarget = 0.99;
    parameter Real dTarget = 200 "[um]";
    parameter Real Tlo = 1223.15 "[K]";
    parameter Real Thi = 1333.15 "[K]";
    parameter Real logFlo = -1.30103 "log10 CH4 [sccm]";
    parameter Real logFhi = 1;
    parameter Real H2lo = 10 "[sccm]";
    parameter Real H2hi = 40 "[sccm]";
    parameter Real tGlo = 2 "[min]";
    parameter Real tGhi = 240 "[min]";
    parameter Real zStart[4] = {-1, -1, -1, -1} "Extra start (unit box), e.g. the acquired candidate; ignored if negative";
    parameter Integer iters = 300;
    parameter Real lr = 0.02;
    final parameter Real z0[4*nStarts] = startsWith(haltonStarts4(nStarts), zStart) "32 elements: small enough for a function binding";
    discrete Integer k(start = 0, fixed = true);
    discrete Real z[4*nStarts](start = z0, each fixed = true);
    discrete Real m[4*nStarts](each start = 0, each fixed = true);
    discrete Real v[4*nStarts](each start = 0, each fixed = true);
    discrete Real g[4*nStarts](each start = 0, each fixed = true);
    discrete Real L[nStarts](each start = 0, each fixed = true);
    discrete Real cov[nStarts](each start = 0, each fixed = true);
    discrete Real d[nStarts](each start = 0, each fixed = true);
    Real Lbest, zBest[4], covBest, dBest;
    Real Tgrowth "[K]";
    Real FCH4 "[sccm]";
    Real FH2 "[sccm]";
    Real tGrowth "[min]";
    Real wallClock(start = 0, fixed = true);
  protected
    final parameter Real zLo[4*nStarts] = zeros(4*nStarts);
    final parameter Real zHi[4*nStarts] = ones(4*nStarts);
  equation
    when sample(0, 1) then
      k = pre(k) + 1;
      (L, g, cov, d) = multistartSurrogate(w, pre(z), covTarget, dTarget, tGlo, tGhi);
      (z, m, v) = CVDLab.Learning.adamStep(pre(z), pre(m), pre(v), g, zLo, zHi, k, if k <= iters then 1 else 0, lr);
    end when;
    (Lbest, zBest, covBest, dBest) = pickBest4(L, pre(z), cov, d);
    Tgrowth = Tlo + zBest[1]*(Thi - Tlo);
    FCH4 = 10^(logFlo + zBest[2]*(logFhi - logFlo));
    FH2 = H2lo + zBest[3]*(H2hi - H2lo);
    tGrowth = tGlo + zBest[4]*(tGhi - tGlo);
    der(wallClock) = 1;
    annotation(experiment(StopTime = 300, Interval = 5), Documentation(info = "<html>
<p>Same objective and multistart Adam as <code>OptimizeRecipe</code>, but the prediction is the
surrogate ensemble's mean and the gradient comes through the networks
(<code>Surrogate.mlpInputGradient</code>) instead of the physics march. H2 is a design variable
here.</p></html>"));
  end OptimizeRecipeSurrogate;

  function startsWith "Replace the last start with z if z is inside the unit box"
    input Real starts[:];
    input Real z[4];
    output Real out[size(starts, 1)];
  protected
    Integer n;
    Real inside;
  algorithm
    out := starts;
    n := size(starts, 1);
    inside := if min(z) >= 0 then 1 else 0;
    for j in 1:4 loop
      out[n - 4 + j] := starts[n - 4 + j] + inside*(z[j] - starts[n - 4 + j]);
    end for;
  end startsWith;

  annotation(Documentation(info = "<html><p>Recipe design: through the twin's kinetics (<code>OptimizeRecipe</code>) or through the learned surrogate (<code>OptimizeRecipeSurrogate</code>).</p></html>"));
end Design;
