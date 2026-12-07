// SPDX-License-Identifier: Apache-2.0
within CVDLab;
package Learning "Fit losses with reverse-mode pullbacks, a small neural network and Adam, all in Modelica"
  constant Integer nHidden = 6 "Hidden units of the residual network";
  constant Integer nWeights = 25 "4*nHidden + 1: W1 (nHidden x 2), b1, W2, b2 packed in one vector";
  constant Real ln10 = 2.302585092994046;

  function arrheniusRate "Lateral growth rate [um/s] in reference-temperature coordinates q"
    input Real T "[K]";
    input Real r "pCH4/pH2 [-]";
    input Real q[4] "{log10 rate coefficient at Tref [um/s], Ev [eV], log10 equilibrium ratio at Tref, Eeq [eV]}";
    input Real Tref "[K]";
    output Real v;
  protected
    Real u;
  algorithm
    u := (1/T - 1/Tref)/CVDLab.kB;
    v := 10^q[1]*exp(-q[2]*u)*(r - 10^q[3]*exp(-q[4]*u));
    annotation(Documentation(info = "<html><p>v = k(T) (r - Keq(T)), with k and Keq Arrhenius about Tref.
Writing the prefactors at Tref removes the near-perfect prefactor/energy correlation of a
narrow temperature range. Equivalent to Kinetics.edgeVelocity with aH = 1.</p></html>"));
  end arrheniusRate;

  function toTheta "Map fitted reference-temperature coordinates to the twin's kinetic parameter vector (edge velocity in um/min)"
    input Real q[4];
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
  end toTheta;

  function rateLoss "Weighted chi-square of the Arrhenius rate law and its reverse-mode pullback dL/dq"
    input Real q[4];
    input Real T[:] "[K]";
    input Real r[size(T, 1)];
    input Real y[size(T, 1)] "Measured rate [um/s]";
    input Real s[size(T, 1)] "Uncertainty [um/s]";
    input Real w[size(T, 1)] "Point weights (1 = in the loss)";
    input Real Tref;
    output Real L;
    output Real g[4];
  protected
    Real W, u, A, K, v, e, vb, Ab, Kb;
  algorithm
    W := max(sum(w), 1);
    L := 0;
    g := zeros(4);
    for i in 1:size(T, 1) loop
      // forward
      u := (1/T[i] - 1/Tref)/CVDLab.kB;
      A := 10^q[1]*exp(-q[2]*u);
      K := 10^q[3]*exp(-q[4]*u);
      v := A*(r[i] - K);
      e := (v - y[i])/s[i];
      L := L + w[i]*e^2/W;
      // reverse: seed dL/dL = 1
      vb := 2*w[i]*e/(s[i]*W);
      Ab := vb*(r[i] - K);
      Kb := -vb*A;
      g[1] := g[1] + Ab*A*ln10;
      g[2] := g[2] - Ab*A*u;
      g[3] := g[3] + Kb*K*ln10;
      g[4] := g[4] - Kb*K*u;
    end for;
  end rateLoss;

  function features "Network inputs: scaled 1/T and scaled ratio"
    input Real T;
    input Real r;
    output Real z1;
    output Real z2;
  algorithm
    z1 := (1e4/T - 7.09)/0.22;
    z2 := (100*r - 1.36)/1.36;
  end features;

  function residualNet "Residual network output [um/s]: one tanh hidden layer, linear output"
    input Real T;
    input Real r;
    input Real wN[nWeights];
    output Real o;
  protected
    Real z1, z2;
  algorithm
    (z1, z2) := features(T, r);
    o := wN[4*nHidden + 1];
    for h in 1:nHidden loop
      o := o + wN[3*nHidden + h]*tanh(wN[h]*z1 + wN[nHidden + h]*z2 + wN[2*nHidden + h]);
    end for;
  end residualNet;

  function initialWeights "Deterministic symmetry-breaking first layer; zero output layer, so the hybrid starts as pure physics"
    output Real wN[nWeights];
  algorithm
    wN := zeros(nWeights);
    for h in 1:nHidden loop
      wN[h] := 0.9*sin(1.7*h + 0.4);
      wN[nHidden + h] := 0.9*cos(2.3*h + 0.1);
      wN[2*nHidden + h] := 0.3*sin(3.1*h);
    end for;
  end initialWeights;

  function hybridLoss "Chi-square of physics + residual network, L2 penalty, and the pullback dL/dwN"
    input Real wN[nWeights];
    input Real q[4] "Physics parameters (frozen)";
    input Real T[:];
    input Real r[size(T, 1)];
    input Real y[size(T, 1)];
    input Real s[size(T, 1)];
    input Real w[size(T, 1)];
    input Real Tref;
    input Real lambda = 1e-3 "L2 weight penalty";
    output Real L;
    output Real g[nWeights];
  protected
    Real W, z1, z2, a, o, e, ob, pb;
  algorithm
    W := max(sum(w), 1);
    L := 0;
    g := zeros(nWeights);
    for k in 1:nWeights loop
      L := L + lambda*wN[k]^2;
      g[k] := 2*lambda*wN[k];
    end for;
    for i in 1:size(T, 1) loop
      (z1, z2) := features(T[i], r[i]);
      o := arrheniusRate(T[i], r[i], q, Tref) + residualNet(T[i], r[i], wN);
      e := (o - y[i])/s[i];
      L := L + w[i]*e^2/W;
      ob := 2*w[i]*e/(s[i]*W);
      g[4*nHidden + 1] := g[4*nHidden + 1] + ob;
      for h in 1:nHidden loop
        a := tanh(wN[h]*z1 + wN[nHidden + h]*z2 + wN[2*nHidden + h]);
        g[3*nHidden + h] := g[3*nHidden + h] + ob*a;
        pb := ob*wN[3*nHidden + h]*(1 - a^2);
        g[h] := g[h] + pb*z1;
        g[nHidden + h] := g[nHidden + h] + pb*z2;
        g[2*nHidden + h] := g[2*nHidden + h] + pb;
      end for;
    end for;
  end hybridLoss;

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
    input Real q[4];
    input Real Tref;
    output Real v[size(T, 1)];
  algorithm
    for i in 1:size(T, 1) loop
      v[i] := arrheniusRate(T[i], r[i], q, Tref);
    end for;
  end predictPhysics;

  function predictHybrid "Physics + residual network rate at every point [um/s]"
    input Real T[:];
    input Real r[size(T, 1)];
    input Real q[4];
    input Real wN[nWeights];
    input Real Tref;
    output Real v[size(T, 1)];
  algorithm
    for i in 1:size(T, 1) loop
      v[i] := arrheniusRate(T[i], r[i], q, Tref) + residualNet(T[i], r[i], wN);
    end for;
  end predictHybrid;

  annotation(Documentation(info = "<html>
<p>Training and calibration code. Each loss returns its value and the gradient computed by a
hand-written reverse sweep (the <code>...b</code> bar variables), the same pattern as Rumoca's
aircraft-design pullback. <code>Validation.GradientCheck</code> compares every gradient with
central differences. <code>adamStep</code> is the optimizer; models call it once per sample
period, so a training run is an ordinary simulation whose time axis counts iterations.</p></html>"));
end Learning;
