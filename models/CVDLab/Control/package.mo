// SPDX-License-Identifier: Apache-2.0
within CVDLab;
package Control "Zone controllers and recipe sequencing"

  block ZonePID "Sampled PI-D zone controller for embedded (eFMI) export: clamped output, conditional-integration anti-windup. The plant model uses the event-free ZonePI."
    parameter Real Ts = 1 "Sample period [s]";
    parameter Real kp = 40 "Proportional gain [W/K]";
    parameter Real Ti = 120 "Integral time [s]";
    parameter Real Td = 0 "Derivative time [s]";
    parameter Real umax = 1500 "Heater rating [W]";
    parameter Real umin = 0;
    input Real r "Setpoint [K]";
    input Real y "Measured temperature [K]";
    discrete Real u(start = 0, fixed = true) "Power command [W]";
    discrete Real e(start = 0, fixed = true) "Control error [K]";
    discrete Real I(start = 0, fixed = true) "Integral state [W]";
    discrete Real uRaw(start = 0, fixed = true);
  equation
    when sample(0, Ts) then
      e = r - y;
      uRaw = kp*e + pre(I) + kp*Td/Ts*(e - pre(e));
      u = min(umax, max(umin, uRaw));
      I = if (uRaw > umax and e > 0) or (uRaw < umin and e < 0) then pre(I) else pre(I) + kp*Ts/Ti*e;
    end when;
  end ZonePID;

  block ZonePI "Continuous PI zone controller with clamped output and back-calculation anti-windup (event-free)"
    parameter Real kp = 40 "Proportional gain [W/K]";
    parameter Real Ti = 120 "Integral time [s]";
    parameter Real Tt = 30 "Anti-windup tracking time [s]";
    parameter Real umax = 1500 "Heater rating [W]";
    parameter Real umin = 0;
    input Real r "Setpoint [K]";
    input Real y "Measured temperature [K]";
    Real I(start = 0, fixed = true) "Integral state [W]";
    Real e "Control error [K]";
    Real uRaw "Unclamped command [W]";
    Real u "Power command [W]";
  equation
    e = r - y;
    uRaw = kp*e + I;
    u = noEvent(min(umax, max(umin, uRaw)));
    der(I) = kp/Ti*e + (u - uRaw)/Tt;
  end ZonePI;

  block HeaterZone "Heater element: rated power and remaining health; thermal lag lives in the furnace hot-face node"
    parameter Real Pmax = 1500 "Rated power [W]";
    parameter Real health = 1 "Fraction of rated power the element can still deliver";
    input Real command "[W]";
    Real P "Delivered power [W]";
  equation
    P = noEvent(min(health*Pmax, max(0, command)));
  end HeaterZone;

  block RecipeSequencer "Ramp, H2 anneal, growth, cool-down"
    parameter Real T0 = 298.15 "Start temperature [K]";
    parameter Real Tgrowth = 1308.15 "Anneal and growth temperature [K]";
    parameter Real ramp = 20 "Heating ramp [K/min]";
    parameter Real tAnneal = 1800 "H2 anneal [s]";
    parameter Real tGrowth = 1800 "Growth with CH4 [s]";
    parameter Real dTzone[3] = {0, 0, 0} "Zone setpoint offsets [K]";
    parameter Real FH2Anneal = 10 "H2 during ramp and anneal [sccm]";
    parameter Real FH2Growth = 10 "H2 during growth [sccm]";
    parameter Real FCH4Growth = 1 "CH4 during growth [sccm]";
    parameter Real FAr = 0 "Ar throughout [sccm]";
    parameter Real P = 50 "Tube pressure [Pa]";
    final parameter Real tRampEnd = (Tgrowth - T0)/(ramp/60);
    final parameter Real tGrowthStart = tRampEnd + tAnneal;
    final parameter Real tGrowthEnd = tGrowthStart + tGrowth;
    Real Tset[3] "Zone setpoints [K]";
    Real FCH4 "[sccm]";
    Real FH2 "[sccm]";
    Real FArSet "[sccm]";
    Real Pset "[Pa]";
    Real phase "1 ramp, 2 anneal, 3 growth, 4 cool";
  protected
    Real Tbase;
  equation
    Tbase = if time < tRampEnd then T0 + ramp/60*time elseif time < tGrowthEnd then Tgrowth else T0;
    for z in 1:3 loop
      Tset[z] = Tbase + (if time < tGrowthEnd then dTzone[z] else 0);
    end for;
    FCH4 = if time >= tGrowthStart and time < tGrowthEnd then FCH4Growth else 0;
    FH2 = if time < tGrowthStart then FH2Anneal elseif time < tGrowthEnd then FH2Growth else FH2Anneal;
    FArSet = FAr;
    Pset = P;
    phase = if time < tRampEnd then 1 elseif time < tGrowthStart then 2 elseif time < tGrowthEnd then 3 else 4;
  end RecipeSequencer;

  annotation(Documentation(info = "<html><p>Zone PI controllers and the recipe sequencer.</p></html>"));
end Control;
