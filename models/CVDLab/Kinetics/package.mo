// SPDX-License-Identifier: Apache-2.0
within CVDLab;
package Kinetics "Graphene nucleation and growth on copper"
  constant Integer nTheta = 12 "Length of the kinetic parameter vector";

  function softplus "Smooth max(z, 0) with width w"
    input Real z;
    input Real w = 1e-3;
    output Real y;
  algorithm
    y := max(z, 0) + w*log(1 + exp(-abs(z)/w));
  end softplus;

  function drivingRatio "Effective carbon chemical-potential ratio x = pCH4 / pH2^aH [Pa^(1-aH)]"
    input Real pCH4 "[Pa]";
    input Real pH2 "[Pa]";
    input Real theta[:];
    output Real x;
  algorithm
    x := max(pCH4, 0)*max(pH2, 1e-6)^(-theta[5]);
  end drivingRatio;

  function equilibriumRatio "Ratio at which edge attachment and H2 etching balance [Pa^(1-aH)]"
    input Real T "[K]";
    input Real theta[:];
    output Real Keq;
  algorithm
    Keq := 10^theta[3]*exp(-theta[4]/(CVDLab.kB*T));
  end equilibriumRatio;

  function edgeVelocity "Lateral edge velocity of a graphene domain [um/min]; negative means net etching"
    input Real T "[K]";
    input Real pCH4 "[Pa]";
    input Real pH2 "[Pa]";
    input Real theta[:];
    output Real v;
  protected
    Real x;
  algorithm
    x := drivingRatio(pCH4, pH2, theta);
    v := 10^theta[1]*exp(-theta[2]/(CVDLab.kB*T))*(x - equilibriumRatio(T, theta))/(1 + x/10^theta[12]);
    annotation(Documentation(info = "<html><p>v = k(T) (x - Keq(T)) / (1 + x/xs): Arrhenius attachment against an
H2 etching equilibrium, levelling off once the driving ratio x passes xs (edge sites saturate,
as in a Langmuir-Hinshelwood law). Etching (x = 0) is unaffected by xs.</p></html>"));
  end edgeVelocity;

  function supersaturation "Carbon supersaturation S - 1 = x/Keq - 1, smoothed to stay positive"
    input Real T "[K]";
    input Real pCH4 "[Pa]";
    input Real pH2 "[Pa]";
    input Real theta[:];
    output Real s;
  algorithm
    s := softplus(drivingRatio(pCH4, pH2, theta)/equilibriumRatio(T, theta) - 1, 1e-3);
  end supersaturation;

  function nucleationRate "Nucleation rate on bare copper before saturation [1/(mm2 min)]"
    input Real T "[K]";
    input Real pCH4 "[Pa]";
    input Real pH2 "[Pa]";
    input Real theta[:];
    output Real J;
  algorithm
    J := 10^theta[6]*exp(-theta[7]/(CVDLab.kB*T))*supersaturation(T, pCH4, pH2, theta)^theta[8];
  end nucleationRate;

  function saturationDensity "Domain density at which capture by existing domains stops nucleation [1/mm2]"
    input Real T "[K]";
    input Real pCH4 "[Pa]";
    input Real pH2 "[Pa]";
    input Real theta[:];
    output Real Nsat;
  algorithm
    Nsat := max(10^theta[9]*exp(theta[10]/(CVDLab.kB*T))*supersaturation(T, pCH4, pH2, theta)^theta[11], 1e-6) "floor: no CH4 means no supersaturation";
  end saturationDensity;

  package Parameters "Kinetic parameter vectors with their sources"
    constant Real logKv0 = 9.11 "theta[1] log10 edge-velocity prefactor [um/min] (placeholder for solid Cu: sets ~6 um/min at 1035 C, the average rate Li et al. arXiv:1010.3903 report)";
    constant Real Ev = 1.9 "theta[2] apparent growth activation energy [eV] (literature: Rein et al., ACS Nano 18, 12503 (2024), Eq. 2, E_gr = 1.9 +/- 0.3 eV)";
    constant Real logKeq0 = -2.16 "theta[3] log10 etch-equilibrium prefactor [-] (literature-derived: b/a from Rein et al. 2024 Fig. 4b and Fig. S10, refit of digitized data)";
    constant Real Eeq = 0.1 "theta[4] etch-equilibrium energy [eV] (literature: Rein et al. 2024, E_et - E_gr = 2.0 - 1.9 eV)";
    constant Real aH = 1 "theta[5] H2 order of the carbon driving ratio (literature: Rein et al. 2024 use the CH4/H2 ratio)";
    constant Real logJ0 = 14.33 "theta[6] log10 nucleation prefactor [1/(mm2 min)] (placeholder: saturates nucleation within about a minute)";
    constant Real En = 4.0 "theta[7] nucleation activation energy [eV] (placeholder)";
    constant Real nJ = 2 "theta[8] supersaturation order of nucleation (placeholder)";
    constant Real logNsat0 = -3.82 "theta[9] log10 saturation-density prefactor [1/mm2] (placeholder: ~50 domains/mm2 at 1035 C, CH4/H2 = 0.1)";
    constant Real ENsat = 1.3 "theta[10] saturation-density energy [eV]; density falls with T (placeholder)";
    constant Real pSat = 0.3333 "theta[11] supersaturation order of the saturation density [-] (placeholder: the exponent of Venables capture theory, N ~ (F/D)^(i/(i+2)) with critical nucleus i = 1; not measured for Cu)";
    constant Real logXs = 3 "theta[12] log10 saturation ratio of the edge velocity [-] (placeholder: no saturation for solid Cu; Rein et al. 2024 liquid-Cu rates level off above a ratio of about 1.5e-2, see the Rein-calibrated set)";
    constant Real prior[nTheta] = {logKv0, Ev, logKeq0, Eeq, aH, logJ0, En, nJ, logNsat0, ENsat, pSat, logXs}
      "Experimental prior: measured apparent energies (Rein 2024) and placeholder prefactors, no fitting";
    annotation(Documentation(info = "<html>
<p>The kinetic parameter vector <code>theta</code>. <code>prior</code> is the <b>experimental
prior</b> (apparent energies measured by Rein et al.); <code>Validation.ValidateKinetics</code>
also has a <b>DFT prior</b> built from the ML-potential barriers. Each entry's description names its source:
<b>literature</b> (with citation), <b>DFT/ML potential</b>, <b>fitted</b> (with the dataset)
or <b>placeholder</b>. Barriers from your own MD/DFT results go here; the Twin vs. Reality panel
then shows how well they predict experiment.</p></html>"));
  end Parameters;

  model GrapheneGrowth "Nucleation, edge growth and KJMA coverage for each substrate cell"
    parameter Integer nS = 4;
    parameter Real theta[nTheta] = Parameters.prior "Kinetic parameters";
    parameter Real cellArea = 1e-3 "One-sided foil area per cell [m2]";
    parameter Real carbonDensity = 3.82e19 "Carbon atoms per m2 of monolayer graphene";
    input Real T[nS] "Foil temperature [K]";
    input Real pCH4[nS] "[Pa]";
    input Real pH2[nS] "[Pa]";
    Real M0[nS](each start = 0, each fixed = true, each nominal = 100) "Extended nuclei count [1/mm2]";
    Real M1[nS](each start = 0, each fixed = true, each nominal = 1e4) "Sum of extended radii [um/mm2]";
    Real M2[nS](each start = 0, each fixed = true, each nominal = 1e6) "Sum of extended areas / pi [um2/mm2]";
    Real N[nS](each start = 0, each fixed = true, each nominal = 100) "Nuclei density [1/mm2]";
    Real rFirst[nS](each start = 0, each fixed = true, each nominal = 100) "Radius of the earliest domains [um]";
    Real v[nS] "Edge velocity [um/min]";
    Real J[nS] "Nucleation rate [1/(mm2 min)]";
    Real coverage[nS] "Graphene coverage fraction";
    Real domainSize[nS] "Equivalent-circle diameter of the actual domains [um]";
    Real largestDomain[nS] "Diameter of the earliest domains [um]";
    Real rC[nS] "Carbon uptake [mol/s]";
  protected
    Real vPos[nS];
    Real X[nS];
  equation
    for j in 1:nS loop
      v[j] = edgeVelocity(T[j], pCH4[j], pH2[j], theta);
      vPos[j] = softplus(v[j], 1e-4);
      J[j] = nucleationRate(T[j], pCH4[j], pH2[j], theta)*softplus(1 - N[j]/saturationDensity(T[j], pCH4[j], pH2[j], theta), 1e-3);
      der(M0[j]) = J[j]/60;
      der(M1[j]) = vPos[j]/60*M0[j];
      der(M2[j]) = 2*vPos[j]/60*M1[j];
      X[j] = CVDLab.pi*M2[j]*1e-6;
      coverage[j] = 1 - exp(-X[j]);
      der(N[j]) = J[j]/60*(1 - coverage[j]);
      der(rFirst[j]) = vPos[j]/60*M0[j]/(M0[j] + 1e-6);
      domainSize[j] = 2*sqrt(coverage[j]*1e6/(CVDLab.pi*(N[j] + 1e-9)));
      largestDomain[j] = 2*rFirst[j];
      rC[j] = exp(-X[j])*CVDLab.pi*1e-6*der(M2[j])*carbonDensity*cellArea/CVDLab.NA;
    end for;
    annotation(Documentation(info = "<html>
<p>Extended moments of the domain-radius distribution (count, sum of radii, sum of squared radii)
give the KJMA coverage 1 - exp(-pi M2). Nucleation runs at the extended rate J and stops as the
nuclei density approaches the capture-limited saturation density, which rises with the carbon
supersaturation (more CH4: more, smaller domains). Edge velocity follows
Arrhenius attachment against an H2 etching equilibrium, with saturation at high driving ratio. Net etching (v &lt; 0) stops growth but
does not shrink domains in this version.</p></html>"));
  end GrapheneGrowth;

  annotation(Documentation(info = "<html><p>Graphene-on-copper growth kinetics.</p></html>"));
end Kinetics;
