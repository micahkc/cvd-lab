// SPDX-License-Identifier: Apache-2.0
within CVDLab;
package Learning "Fit losses with reverse-mode pullbacks and Adam, all in Modelica"
  constant Real ln10 = 2.302585092994046;
  constant Integer nQ = 5 "Fitted physics parameters";

  function arrheniusRate "Lateral growth rate [um/s] in reference-temperature coordinates q"
    input Real T "[K]";
    input Real r "pCH4/pH2 [-]";
    input Real q[nQ] "{log10 rate coefficient at Tref [um/s], Ev [eV], log10 equilibrium ratio at Tref, Eeq [eV], log10 saturation ratio rs}";
    input Real Tref "[K]";
    output Real v;
  protected
    Real u;
  algorithm
    u := (1/T - 1/Tref)/CVDLab.kB;
    v := 10^q[1]*exp(-q[2]*u)*(r - 10^q[3]*exp(-q[4]*u))/(1 + r/10^q[5]);
    annotation(Documentation(info = "<html><p>v = k(T) (r - Keq(T)) / (1 + r/rs), with k and Keq Arrhenius about Tref.
Writing the prefactors at Tref removes the near-perfect prefactor/energy correlation of a
narrow temperature range. The saturation ratio rs levels the rate off at high CH4/H2 without
touching the etching end (r = 0). Same law as Kinetics.edgeVelocity with aH = 1.</p></html>"));
  end arrheniusRate;

  function toTheta "Map fitted reference-temperature coordinates to the twin's kinetic parameter vector (edge velocity in um/min)"
    input Real q[nQ];
    input Real Tref;
    input Real theta0[Kinetics.nTheta] "Entries not fitted are copied from here";
    output Real theta[Kinetics.nTheta];
  algorithm
    theta := theta0;
    theta[1] := q[1] + log10(60) + q[2]/(CVDLab.kB*Tref*ln10);
    theta[2] := q[2];
    theta[3] := q[3] + q[4]/(CVDLab.kB*Tref*ln10);
    theta[4] := q[4];
    theta[5] := 1;
    theta[12] := q[5];
  end toTheta;

  function rateLoss "Weighted chi-square of the Arrhenius rate law and its reverse-mode pullback dL/dq"
    input Real q[nQ];
    input Real T[:] "[K]";
    input Real r[size(T, 1)];
    input Real y[size(T, 1)] "Measured rate [um/s]";
    input Real s[size(T, 1)] "Uncertainty [um/s]";
    input Real w[size(T, 1)] "Point weights (1 = in the loss)";
    input Real Tref;
    output Real L;
    output Real g[nQ];
  protected
    Real W, u, A, K, rs, S, v, e, vb, Ab, Kb, Sb;
  algorithm
    W := max(sum(w), 1);
    L := 0;
    g := zeros(nQ);
    rs := 10^q[5];
    for i in 1:size(T, 1) loop
      // forward
      u := (1/T[i] - 1/Tref)/CVDLab.kB;
      A := 10^q[1]*exp(-q[2]*u);
      K := 10^q[3]*exp(-q[4]*u);
      S := 1 + r[i]/rs;
      v := A*(r[i] - K)/S;
      e := (v - y[i])/s[i];
      L := L + w[i]*e^2/W;
      // reverse: seed dL/dL = 1
      vb := 2*w[i]*e/(s[i]*W);
      Ab := vb*(r[i] - K)/S;
      Kb := -vb*A/S;
      Sb := -vb*A*(r[i] - K)/S^2;
      g[1] := g[1] + Ab*A*ln10;
      g[2] := g[2] - Ab*A*u;
      g[3] := g[3] + Kb*K*ln10;
      g[4] := g[4] - Kb*K*u;
      g[5] := g[5] - Sb*(r[i]/rs)*ln10;
    end for;
  end rateLoss;

  function adamStep "One projected Adam step; active = 0 leaves every state unchanged"
    input Real x[:];
    input Real m[size(x, 1)];
    input Real v[size(x, 1)];
    input Real g[size(x, 1)];
    input Real lower[size(x, 1)];
    input Real upper[size(x, 1)];
    input Real k "Step count of this optimizer, from 1";
    input Real active;
    input Real lr;
    input Real beta1 = 0.9;
    input Real beta2 = 0.999;
    input Real epsilon = 1e-8;
    output Real xn[size(x, 1)];
    output Real mn[size(x, 1)];
    output Real vn[size(x, 1)];
  protected
    Real mt, vt, kk;
  algorithm
    kk := max(k, 1);
    for j in 1:size(x, 1) loop
      mt := beta1*m[j] + (1 - beta1)*g[j];
      vt := beta2*v[j] + (1 - beta2)*g[j]^2;
      mn[j] := m[j] + active*(mt - m[j]);
      vn[j] := v[j] + active*(vt - v[j]);
      xn[j] := x[j] + active*(min(upper[j], max(lower[j], x[j] - lr*(mt/(1 - beta1^kk))/(sqrt(vt/(1 - beta2^kk)) + epsilon))) - x[j]);
    end for;
  end adamStep;

  function rmsError "Root-mean-square error over the points selected by w"
    input Real v[:];
    input Real y[size(v, 1)];
    input Real w[size(v, 1)];
    output Real rms;
  protected
    Real acc, W;
  algorithm
    acc := 0;
    W := 0;
    for i in 1:size(v, 1) loop
      acc := acc + w[i]*(v[i] - y[i])^2;
      W := W + w[i];
    end for;
    rms := sqrt(acc/max(W, 1));
  end rmsError;

  function predictPhysics "Physics rate at every point [um/s]"
    input Real T[:];
    input Real r[size(T, 1)];
    input Real q[nQ];
    input Real Tref;
    output Real v[size(T, 1)];
  algorithm
    for i in 1:size(T, 1) loop
      v[i] := arrheniusRate(T[i], r[i], q, Tref);
    end for;
  end predictPhysics;

  annotation(Documentation(info = "<html>
<p>Training and calibration code. Each loss returns its value and the gradient computed by a
hand-written reverse sweep (the <code>...b</code> bar variables), the same pattern as Rumoca's
aircraft-design pullback. <code>Validation.GradientCheck</code> compares every gradient with
central differences. <code>adamStep</code> is the optimizer; models call it once per sample
period, so a training run is an ordinary simulation whose time axis counts iterations.</p></html>"));
end Learning;
