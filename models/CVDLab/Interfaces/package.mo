// SPDX-License-Identifier: Apache-2.0
within CVDLab;
package Interfaces "Connectors"
  connector HeatPort "Thermal port; Q_flow is positive into the component"
    Real T "Temperature [K]";
    flow Real Q_flow "Heat flow into the component [W]";
  end HeatPort;
end Interfaces;
