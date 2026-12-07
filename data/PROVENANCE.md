# Data provenance: graphene-on-Cu CVD growth kinetics validation data

Collected 2026-12-05. Every number in the CSVs comes from a figure in the cited papers. Values were pulled from vector paths where possible, otherwise digitized from pixels. No points were invented or interpolated. Uncertainties are given per point. The scripts in `scripts/` regenerate every CSV from the files in `raw/` (run them with `python3 -I`; they need numpy, PIL and scipy). Downloaded files were treated as untrusted data and were never executed. SHA-256 hashes for all files are listed at the end. The `raw/` folder (the downloaded papers, SI and movies) is not in the public repository because those files belong to their publishers; fetch them from the sources below and check them against the hashes.

## Sources

**[R] Rein et al. 2024.** V. Rein, H. Gao, H. H. Heenen, W. Sghaier, A. C. Manikas, C. Tsakonas, M. Saedi, J. T. Margraf, C. Galiotis, G. Renaud, O. V. Konovalov, I. M. N. Groot, K. Reuter, M. Jankowski, "Operando Characterization and Molecular Simulations Reveal the Growth Kinetics of Graphene on Liquid Copper During Chemical Vapor Deposition", *ACS Nano* 18(19), 12503-12511 (2024). DOI 10.1021/acsnano.4c02070. License CC-BY 4.0.
- Main text (open access): https://www.ncbi.nlm.nih.gov/pmc/articles/PMC11100484/ is saved as `raw/rein2024/pmc.html`, with the PMC figure JPEGs `raw/rein2024/nn4c02070_000*.jpg`.
- Supporting Information: `nn4c02070_si_001.pdf` and Movies S1/S2 (`.avi`). Direct PMC and ACS downloads were blocked by a bot challenge, so these came from the Europe PMC service `https://www.ebi.ac.uk/europepmc/webservices/rest/PMC11100484/supplementaryFiles` as `raw/rein2024/epmc_suppl.zip`, extracted to `raw/rein2024/epmc_suppl/`.
- Preprint arXiv:2305.18331 v1-v4 is in `raw/rein2024_arxiv/`. Every e-print for every version is a PDF only: no TeX source and no vector figures. **v4 matches the published version.** In v4 PDF page 9, Figure 4 is embedded as a lossless (Flate) 693x1447 RGB image (`v4_p9-000.png`). This is the same figure as the published PMC Figure 4 (`nn4c02070_0004.jpg`), which I checked visually: same layout, markers and values. I used it in preference to the lossy PMC JPEG because its colors are exact. **v1 (2023) has different, superseded data**: growth rates about 25% higher and different DFT barriers (1.71 +/- 0.15 and 2.09 +/- 0.02 eV). `v1_p10-000.png` is kept only for reference. Do not use v1 numbers.
- **Data availability:** there is no data-availability statement and no Zenodo or figshare deposit. PMC "Associated Data" lists only the SI PDF and two AVI movies. The paper has no numeric tables of growth rates. All rate data therefore had to be digitized from figures.

**[L] Li et al. 2010/2011.** X. Li, C. W. Magnuson, A. Venugopal, E. M. Vogel, R. S. Ruoff, L. Colombo, "Large domain graphene", arXiv:1010.3903 (v1, 19 Oct 2010; the only version). It was published as "Large-Area Graphene Single Crystals Grown by Low-Pressure Chemical Vapor Deposition of Methane on Copper", *J. Am. Chem. Soc.* 133, 2816 (2011). The e-print at https://arxiv.org/e-print/1010.3903 is the PDF itself, with no source tarball: `raw/li2010/arxiv_1010.3903_eprint.pdf`. The growth-kinetics plot in it is **vector graphics**.
- **I did not access the JACS version, which is paywalled.** All Li data and conditions here come from the arXiv version. The JACS article may contain revised data or more conditions, such as H2 flow.

---

## li2010_domain_vs_time.csv  (10 points)
- **Source:** [L] arXiv PDF page 6, the plot captioned "Figure 1. Graphene growth inside the enclosure for two methane flow rates as a function of time under isobaric conditions, P_CH4 = 30mTorr." It is the second figure in the PDF to be labelled "Figure 1". Y axis: "Branch Length (um)". X axis: "Time (min)".
- **Method: vector extraction.** `mutool draw -F trace` on page 6 gives `raw/li2010/page6_mutool_trace.xml`, which `scripts/extract_li2010_vector.py` parses.
  - Axes were calibrated from the tick-stroke coordinates: x = 0 at 206.22 pt and 100 at 437.94 pt; y = 0 at 277.14 pt and 150 at 99.90 pt.
  - The series were identified by the fill color of each legend marker and the position of the matching legend text: blue (0,0,1) is CH4 = 0.2 sccm and red (1,0,0) is CH4 = 0.7 sccm.
  - Each marker is a filled square path; its center is the data point.
  - The error bars are the plotted ones, read from the horizontal 3.42-pt cap strokes and given as separate lower and upper half-lengths.
- **Digitization uncertainty:** +/-0.05 min and +/-0.1 um. This comes from path coordinates rounded to about 0.02 pt (1 pt = 0.43 min = 0.85 um). Times come out at 4.98, 9.97, 15.01, 29.98, 45.00 and 75.00 min, i.e. nominally 5, 10, 15, 30, 45 and 75 min.
- **Columns:** `domain_size_approx_um_2x_branch` = 2 x branch length. The basis is the paper's statement "the average domain branch length (about half the domain size)". It is approximate, not a measured domain size.
- **Conditions as stated in the arXiv version:**
  - Cu foil enclosure; growth on the inside surface.
  - "very low pressure CVD, less than 50 mTorr"; "very low pressures, ~ 0.04 mbar"; the figure caption gives "P_CH4 = 30mTorr" under isobaric conditions.
  - CH4 flows 0.2 and 0.7 sccm.
  - Temperature "around 1000 C"; the Fig. 1A domain was grown at 1035 C at an average rate of about 6 um/min.
  - **The H2 flow is not stated in the arXiv version.**
  - The 0.7 sccm series has no points after 30 min.

## rein2024_rate_vs_ratio.csv  (62 points: 5 temperatures x up to 13 pCH4/pH2 values)
Lateral (effective-radius) growth rate against pCH4/pH2 at T = 1368, 1399, 1416, 1433 and 1456 K. Negative values are etching.
- **Sources, merged by `scripts/merge_rein_rate_vs_ratio.py`:**
  - pCH4/pH2 = 0 (pure etching): [R] SI **Figure S10**. The CSV gives the etch-rate magnitudes with the sign set negative. See `rein2024_etching_arrhenius_figS10.csv`.
  - 0.18-1.81 x 10^-2: [R] **Figure 4b** (Arrhenius panel). It has the same data as Fig. 4a, but its y scale is three times finer (260.5 px per um/s against 86.25), and every point has a horizontal 1/T error bar through its exact center.
  - 2.17 and 2.72 x 10^-2: [R] **Figure 4a**.
  - `crosscheck_fig4a_um_per_s` is the independent Fig. 4a value wherever the Fig. 4a marker could be located automatically. Fig. 4a and Fig. 4b agree to within 0.01 um/s, and S10 agrees with Fig. 4a to within 0.013 um/s.
- **Method: raster digitization** of the lossless arXiv v4 PNG and the SI images. All calibration came from detected tick marks.
  - Fig. 4b (`digitize_rein_fig4b.py`): the data y is the row of the horizontal error bar. 45 points were found automatically. Four were found by viewing 12x zoomed crops because the bar was hidden by red fit curves: 1433 K at 0.18 and 0.36, 1416 K at 0.18, and 1399 K at 0.54.
  - Ratio assignment: at each temperature the points are sorted by rate and matched to ascending ratios. Rate rises monotonically with ratio at every temperature, and I checked the assignment against Fig. 4a and the marker shapes. 1399 K has no 1.63 x 10^-2 point, consistent with Fig. 4a.
  - Fig. 4a (`digitize_rein_fig4a.py`): legend-symbol template matching per color series, taking the symbol centroid as the point. I checked that triangles are anchored at the centroid against the Fig. 4b error bars.
- **Digitization uncertainty (column):** +/-0.006 um/s for automatic Fig. 4b points, +/-0.01 for manual ones, +/-0.02 to 0.05 for Fig. 4a points (0.05 where partly occluded), and about 0.5% for the S10 points.
- **pCH4/pH2 values:** nominal values from the text and figure ticks. They form a grid of steps of about 0.181 x 10^-2. The values 0.91 and 1.09 are never written in the text; they are inferred from that step and confirmed by the digitized x positions (0.908 and 1.088).
- **`pCH4_mbar_assuming_pH2_18.18mbar`** = ratio x 18.18 mbar, using the default pH2 stated in the SI. The authors say pH2 was held constant. Note that adding up to 26 sccm of CH4/Ar to 220 sccm at a fixed 200 mbar would nominally lower pH2 to about 16.3 mbar, and the SI microkinetic model uses pH2 = 1.58e-2 atm (16.0 mbar).
- **Error bars:** these are the paper's plotted error bars. Their meaning is not defined beyond the Fig. 4 caption: "the larger error bar at 2.17 x 10-2 results from a poor statistics for this point". Overlapping bars in Fig. 4b make automatic cap detection ambiguous, so each bar carries an `errbar_status`:
  - `cross-checked vs Fig.4a`: Fig. 4a and Fig. 4b agree within 0.02 um/s. Reliable.
  - `unverified (overlapping bars)` and `from Fig.4a only (unverified)`: use with caution. Some are clearly wrong, for example 0.2-0.28 um/s at points where the plot visibly shows about 0.05.
  - The 2.17 x 10^-2 bars (1.27, 1.27 and 0.72 um/s) were measured by hand from cap rows. For 1433 K only the upper half is visible.
  - For modeling, a floor of about 0.05-0.1 um/s is a reasonable stand-in for unknown bars. That is my suggestion, not a value from the paper.
- **Conditions:**
  - Total pressure 200 mbar; Ar 200 sccm; H2 20 sccm (pH2 = 18.18 mbar).
  - CH4 supplied as 2% CH4 in Ar at 0-26 sccm, giving pCH4/pH2 = 0-2.72 x 10^-2.
  - Liquid Cu on a W support; T +/-5 K.
  - Growth rate = d(R_eff)/dt, with R_eff = 2A/L, the area/circumference ratio averaged over the flakes in each frame.

## rein2024_arrhenius.csv  (54 rows)
- **Source:** [R] **Figure 4b**: 49 points, pCH4/pH2 = 0.18-1.81 x 10^-2 at five temperatures. It also contains the 5 pure-etching points of **Figure S10**, with pCH4/pH2 = 0 and the sign set negative. Method, uncertainties and error-bar flags are the same as in the previous section.
- `invT_1e-4_per_K` is the nominal 1e4/T. Digitized x positions agree with the nominal values to within 0.001 x 10^-4 K^-1.
- `invT_errbar_halfwidth` is the plotted horizontal error bar. It is about 0.03 x 10^-4 K^-1, which corresponds to roughly +/-6 K; the text states 5 K. Values above 0.04 come from merged bars and should be ignored.
- **Reported fit:** Eq. 2 is GR = a exp(-E_gr/kT) - b exp(-E_et/kT), with **E_gr = 1.9 +/- 0.3 eV** and **E_et = 2.0 +/- 0.1 eV**. The paper does not report a or b.
- **Check (my refit, not reported data):**
  - A straight Arrhenius fit to the S10 points gives E_et = 2.02 eV and b = 3.3e6 um/s.
  - Fitting Eq. 2 to the digitized Fig. 4b data, with E_et and b fixed, a fitted separately for each ratio and one shared E_gr, gives **E_gr = 1.87 +/- 0.05 eV**, which reproduces the reported 1.9 eV.
  - The fitted a values (um/s) by pCH4/pH2 (x 10^-2): 0.18: 7.2e5; 0.36: 1.5e6; 0.54: 2.3e6; 0.73: 3.4e6; 0.91: 4.2e6; 1.09: 5.2e6; 1.27: 6.2e6; 1.45: 7.0e6; 1.63: 8.3e6; 1.81: 8.7e6. They rise roughly linearly with pCH4/pH2.

## rein2024_etching_arrhenius_figS10.csv  (5 points)
- **Source:** [R] SI p. S8, **Figure S10**, "Arrhenius plot of the etching rates for pCH4 = 0. The fit gives Eet = 2.0+/-0.1 eV." The image is `raw/rein2024/si_figs/si_p7p8-005.png`, the JPX embedded in the SI PDF decoded with `pdfimages -png`.
- **Method:** `digitize_rein_figS10.py`, raster. The y axis is logarithmic. The 17 minor ticks fit a log axis whose major ratio is exactly e: the "0.15" label sits at 0.40/e = 0.147, and the fit residuals are at most 2 px. If the label is instead taken as exactly 0.15 (`etch_rate_alt_reading_um_per_s`), values rise by at most 2.4%. Each data y is the row of that point's horizontal error bar.
- **Uncertainty:** about +/-1.5 px, i.e. +/-0.5% of the value. The vertical error bars lie inside the markers and were not resolved; their size is roughly +/-1-2%.
- **Conditions:** H2/Ar only (Ar 200 sccm, H2 20 sccm, 200 mbar), no CH4.

## rein2024_radius_vs_time.csv  (226 points, 7 traces)
- **Source:** [R] SI p. S7, **Figure S7**: effective radius R_eff averaged over the flakes in each frame, against time, in four panels by pCH4/pH2 group: (a) 0.18-0.54, (b) 0.73-1.27, (c) 1.45-1.63 and (d) 1.81-2.72 x 10^-2, at five temperatures. The figure is embedded as two JPX images (top and bottom halves); I decoded both and stacked them, and the y scale runs continuously across the seam.
- **Important limitations:**
  - The figure only gives the **pCH4/pH2 group range**, not the exact ratio of each trace.
  - "The time is reset to zero each time the methane flow changes", and the x-axis position "can be considered arbitrary". **Only the slopes are meaningful.**
  - The paper gives the per-point error as 4 um (pixel size).
- **Traces:** I digitized seven traces that are visually isolated and have unambiguous colors (`trace_id`):

  | trace_id | T (K) | pCH4/pH2 group (x 10^-2) | Slope (um/s) |
  |---|---|---|---|
  | S7a_1433K_top | 1433 | 0.18-0.54 | 0.17 |
  | S7a_1456K_flat | 1456 | 0.18-0.54 | 0.016 (close to equilibrium) |
  | S7b_1433K_top | 1433 | 0.73-1.27 | 0.59 |
  | S7b_1456K_upper | 1456 | 0.73-1.27 | 0.60 |
  | S7c_1433K_left | 1433 | 1.45-1.63 | 1.31 |
  | S7c_1399K | 1399 | 1.45-1.63 | 0.99 |
  | S7d_1399K | 1399 | 1.81-2.72 | 0.97 |

  These are my linear fits. All seven traces are linear, with RMS residuals of 0.3-2.8 um. The slopes are consistent with Fig. 4a rates within each group, for example 0.99 um/s against 1.05 um/s for 1399 K at 1.45 x 10^-2. **That match to a specific ratio is an inference, not stated by the paper.**
- **Method:** `digitize_rein_figS7.py`, raster. Each trace is isolated with a hue/saturation mask for its temperature color inside a hand-chosen box, and its y is the mean of the matching pixels in each column. The script samples every 6 px, about 6.5 s. I checked the result by overlaying the digitized points on the image.
  - Calibration: 0.2 mm per 245.75 px (0.81 um/px); 5 min per 277 px.
- **Digitization uncertainty:** +/-2.5 um in R (about half the line width plus calibration and JPX compression) and +/-0.02 min.
- **Conditions:** as for Fig. 4.

## rein2024_rate_vs_pH2_figS1.csv  (10 points; bonus)
- **Source:** [R] SI p. S3, **Figure S1**, "Lateral growth rates as a function of hydrogen pressure". These runs used 5% CH4 in Ar at up to 75 sccm, H2 up to 20 sccm, a total flow of 220-300 sccm and 200 mbar total.
- **Coverage:** only the isolated points at pH2 of about 5.2, 9.65 and 14 mbar (1368, 1416 and 1456 K), plus the pH2 = 0 point. The cluster at 16-18 mbar repeats the Fig. 4a data and was not digitized.
- **Missing pCH4:** pCH4 is stated only for the maximum at 9.65 mbar ("CH4/H2 ratio of 0.19"). For the other points it is not given.
- **Method:** raster. Error-bar cap midpoints were measured with color masks plus connected-component labelling; the pixel values are recorded in `scripts/digitize_rein_figS1.py`.
- **Uncertainty:** +/-0.05 mbar and +/-0.05 um/s.
- The published values (peak 20.4 um/s at 1456 K) are lower than in preprint v1 (about 25 um/s).

## rein2024_fig4a_autodigitized.csv / rein2024_fig4b_autodigitized.csv
These are intermediate outputs of the panel digitizers and inputs to the merge. Fig. 4a has 46 markers found automatically. Markers at low ratio, where five series overlap heavily, could not be located and are absent. The `template_score` column gives the fraction of the marker that is visible.

## rein2024_parameters.json
These are the reported kinetic parameters with exact quotes and locations: experimental activation energies (main text Eq. 2, Fig. 4b, Fig. S10) and the free-energy barriers from the DFT-trained MTP.
- **Barriers:** main text section "Free-Energy Simulations and Microkinetic Model" and Fig. 5; SI Tables S1, S2 and S3. The main text quotes the **corrected** Table S3 values.
- **Microkinetic model:** reactions, the Eyring rate constant, free parameters (dG_CH4-ads, f_attachment) and conditions, from SI pp. S16-S19.
- **Key numbers:**
  - E_gr = 1.9 +/- 0.3 eV; E_et = 2.0 +/- 0.1 eV.
  - Monomer attach/detach on the zigzag edge: 1.51/1.87 eV. Dimer: 1.38/1.99 eV.
  - Dimer formation 1.44 eV; dimer about 0.3 eV more stable than two monomers.
  - 5-ring opening 1.35 eV in the main text, 1.37 eV in SI Table S3.
  - The model reproduces E_gr if the CH4 dissociation barrier is 1.5-2.2 eV. Attachment then contributes less than 25% of rate control, and dimer attachment about 10%.
  - f_attachment <= 0.01.
- **Inconsistencies in the paper, recorded as printed:**
  - Ring-opening barrier: 1.35 eV (main text) against 1.37 (Table S3, corrected) and 1.39 (Tables S1/S2, uncorrected).
  - The typo "0.18-1.81 x 102".

## What I could not get
- **Original numeric data** for either paper: none is deposited or tabulated.
- **Reliable vertical error bars for many Fig. 4b points**, because the bars overlap. They are flagged.
- **Exact pCH4/pH2 for individual traces in Fig. S7**, which the paper gives only as group ranges.
- **The JACS 2011 version of Li et al.**, which is paywalled and was not accessed. The H2 flow for the Li growth series is therefore not recorded.
- **Vector figures for Rein et al.:** all versions embed raster images.
- **Data from the Movies S1/S2** (AVI, saved in `raw/`): not analysed.
- **Fig. S9** (diameter vs time during coalescence, 1.27 x 10^-2): not digitized.

---

## SHA-256 manifest

```
c2522d456cf333aa5b4419ac77b4e2d91f82afa9e29b1c87f2e31e5739696fc1  ./li2010_domain_vs_time.csv
16870992a0a304ef69a3a141147f4dfccc770a99f4bb645bcf4402824d4264e8  ./raw/li2010/arxiv_1010.3903_eprint.pdf
b18e51c999def4abb894bf41c037c1ddc03f569da1d73ae78c1e7bf52abecca1  ./raw/li2010/li.txt
86dabb116d41cb456851a0ebaca24cb3022ba079778d74cc153c6cdd1249a295  ./raw/li2010/page6_mutool_trace.xml
b1cfa74244f15fa1de625021fb8766d62cc9671ef1e62c3c581e176e66375184  ./raw/rein2024_arxiv/arxiv_2305.18331v1.pdf
0f848d2612a9ed9f5e66611ec70be9119965c689021ac4b3e412f8db5d88ad80  ./raw/rein2024_arxiv/arxiv_2305.18331v2.pdf
4caac3c3b81679754338dddfa85549dda6e5ad0903c833f09da33da596d3cec0  ./raw/rein2024_arxiv/arxiv_2305.18331v3.pdf
cb6d2e1162e4e00d3dcf8daeb95c845fecabc55fe18bddad20df1814f62868a1  ./raw/rein2024_arxiv/arxiv_2305.18331v4.pdf
9684dd0f76ab750cf17c4227661308997b0fd5eea3516d39018cb72702441409  ./raw/rein2024_arxiv/v1_p10-000.png
bdf697c75bafdc92e224aef3e4ac5aefed5d92456f9ea07153684df09a2bed5e  ./raw/rein2024_arxiv/v4_p9-000.png
10d584a6a911904e5bd93a8c7b92f91887591e6374f94569b6e60540465d349d  ./raw/rein2024/epmc_suppl/nn4c02070_si_001.pdf
ff4aedb072e5872c61ad04ca1704cc9cf65935771ff387635c1f60c3717612ed  ./raw/rein2024/epmc_suppl/nn4c02070_si_002.avi
c5095fc115faa55151eb276cc4be00054aad348179f24b211931bd64ea89ba23  ./raw/rein2024/epmc_suppl/nn4c02070_si_003.avi
ebb7ccffd858908a85afb09a28301f7b49200959c2635c20be8af4fb3fffb66d  ./raw/rein2024/epmc_suppl.zip
07e51150b73a5e5645b1ec8ef5547a669ceb4e049054e366daf57534fbebd4e1  ./raw/rein2024/nn4c02070_0001.jpg
1c774d2c68b57b2835feac6a0cd5e372f8af9f2f58c9507a0f7c673e9017650b  ./raw/rein2024/nn4c02070_0002.jpg
c81b6f20a0179e385ac6974f7a087fb4637ccde9a395d3a905c9f33dbe799298  ./raw/rein2024/nn4c02070_0003.jpg
1707f7dedfad434109b49a3d6ab330c8a93a6ac75c99535f46d41546a10c008f  ./raw/rein2024/nn4c02070_0004.jpg
338c1f0791d25af141db1c9ae450135dce09bb5d200b44fbd012d586021a5546  ./raw/rein2024/nn4c02070_0005.jpg
7ba0b6bff7531210009b7f1aef284e5640938e5f0891f5924e2217b5f7ccfe38  ./raw/rein2024/nn4c02070_0006.jpg
cb057d7550b5675e228aa5618c0692cd41fc1673c5a7bc300e0b2e294ef573e9  ./raw/rein2024/nn4c02070_m001.jpg
b21f3079abb5045cce9883ecaeb6df123f92a2e51e221377623aebc8ae6641e9  ./raw/rein2024/nn4c02070_m002.jpg
0a9e96079ba995d2f5340fb8ec22c406af293b7c26ddcabf44ed259e268b5bd1  ./raw/rein2024/pmc.html
4fc6b8b97ce2a3cf40fb9db42eee501fe670439c1e7197f4f8631dded29db8e4  ./raw/rein2024/si_figs/si_p3-000.png
10e698dc054404601328f0cc2a2ced5b206c4d92033cdedb06fc98a8f6ab45dd  ./raw/rein2024/si_figs/si_p7p8-000.png
c94160fa17a2553074ede6fde49fd2688e472c4e3e4180359b7eebae082a79d5  ./raw/rein2024/si_figs/si_p7p8-001.png
8a2d9936cd4588aa13539b95f762149635bdd0995fee34cac7fe92702e777ea0  ./raw/rein2024/si_figs/si_p7p8-002.png
0d8c75cc1dcd3024b760f04800de6f1ecb6a4a5549fba1555299116218b107dd  ./raw/rein2024/si_figs/si_p7p8-003.png
2e3330aad009d8be1d0340f88d492c2df7df39d1506fdb1a1b00be9183310b95  ./raw/rein2024/si_figs/si_p7p8-004.png
e44d831cb54b8043c0b0987fc55f1da066e141272c6555f47f661f948f5a9e8c  ./raw/rein2024/si_figs/si_p7p8-005.png
c2015b91545817fa17292406df9229ced39a711f7ab2ebecb3f4bee570fff804  ./rein2024_arrhenius.csv
9b51fd9647a6075b5cd1c941472379bcbd1c1d62ee01958dba139d3e8f5e9faf  ./rein2024_etching_arrhenius_figS10.csv
acf810389cbf48c8492582582006cafd5a7e64b3af303897f3daf571dc4e3148  ./rein2024_fig4a_autodigitized.csv
937a795c7cfa50b74de39a7a3b7cb499b278b441bedb8d6c7b978b0dd2062812  ./rein2024_fig4b_autodigitized.csv
1cd0afae443554d30a82fea46521250b2c1ae141d2423c3e884c981824b42263  ./rein2024_parameters.json
691e5ac278d31fa076f91828fdb85802cf7fe0d4c3b50b899471f6dd37f10197  ./rein2024_radius_vs_time.csv
cc65940fbc4a46d12322f77068d5dc7fdea91f33358e7241a85068e8a60a9d0d  ./rein2024_rate_vs_pH2_figS1.csv
9171d6aecb523e0351bc7ce8cbe2def04a3b5d4eb03f288a5bd161788f8e2221  ./rein2024_rate_vs_ratio.csv
b3c7a1d4b8a578e970c3b903c4cec4f7b01f9233a36947b6d38f9b6ddde1ea7a  ./scripts/digitize_rein_fig4a.py
056f925011310a92b8750e7c811cd75a214f6103972615535b46af2aefc30a16  ./scripts/digitize_rein_fig4b.py
509af55c232c48a596a234956524cdf1a161d3d5c0790bafd1c2fba2cf7c8ec6  ./scripts/digitize_rein_figS10.py
eb638017f0056a01597c79b8a252a81245be7b243c74cc0ccfc7bdf9f05e8d47  ./scripts/digitize_rein_figS1.py
bfbd685ceb78a3ebfbb9ad535918815b71be43fd646508203e293e8e44b3a068  ./scripts/digitize_rein_figS7.py
650c8fc52aec752865729e075a7f31c80695be3e24adfbf8c12091ac1293ecaf  ./scripts/extract_li2010_vector.py
5988cb4ac249deac7659d5f54c96ba7f6afad3d73d8ad6adea10483a02929602  ./scripts/merge_rein_rate_vs_ratio.py
62dfe5bcd6a79e74844e45d22c0ff51794b6a6d4ee10e4bf7bd698aba9140d6a  ./scripts/rein_fig4_common.py
```

PROVENANCE.md itself is not hashed (self-reference). Regenerate with: `cd data && find . -type f ! -name PROVENANCE.md | sort | xargs sha256sum`
