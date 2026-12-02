FARMALERT: A WEB-BASED DISEASE SURVEILLANCE AND BIOSECURITY COMPLIANCE MONITORING SYSTEM FOR SWINE AND POULTRY FARMS IN RURAL BARANGAYS OF SAN PABLO CITY, LAGUNA

A Capstone Project
Presented to
College of Computer Studies and Technology
Dalubhasaan ng Lunsod ng San Pablo
San Pablo City, Laguna

In Partial Fulfillment of the Requirements for the Degree of
Bachelor of Science in Information Systems

By:
Binladen D. Macasimbar
Cedrick A. Opulencia
Franz Andrei D. Dayo
John Raven S. Basto
Ken Clarence S. Saniel
Mark Jhorcel R. Tibayan

November, 2026

---

TABLE OF CONTENTS

PRELIMINARIES
Title Page
Table of Contents
List of Figures
List of Tables

CHAPTER I. THE PROBLEM AND ITS BACKGROUND
Introduction
Background of the Study
Objectives of the Study
Purpose and Description
Significance of the Study
Scope and Limitations
Theoretical Framework
Conceptual Framework
Definition of Terms

CHAPTER II. REVIEW OF LITERATURE AND SYSTEMS
Technical Background
Literature Review
Related Systems
Project Synthesis

---

CHAPTER I
THE PROBLEM AND ITS BACKGROUND

This chapter includes the Introduction, Background of the Study, Objectives of the Study, Purpose and Description, Significance of the Study, Scope and Limitations, Theoretical Framework, Conceptual Framework, and Definition of Terms.

Introduction

Swine and poultry production serves as a primary source of food security and income for rural communities across the Philippines, according to the Department of Agriculture (DA-BAI, 2023). Maintaining healthy livestock ensures a steady supply of safe, affordable meat while sustaining the local agricultural economy. Under the One Health Framework, animal health, environmental management, and human well-being directly influence one another. Effective disease surveillance therefore forms a critical foundation for sustainable livestock management, as preventing localized outbreaks directly protects public health and food stability.

This study also aligns with United Nations Sustainable Development Goal 3 (Good Health and Well-Being) by strengthening local disease prevention efforts. As stated in the Sustainable Development Goals guidelines (UN, 2015), early identification of biological threats is essential for health security. While FarmAlert focuses on animal health, tracking livestock conditions and farm biosecurity plays an indirect role in public health protection. Certain animal pathogens pose risks to food safety, while unmonitored farm sanitation vulnerabilities can accelerate disease transmission across communities. Early surveillance of disease incidents and biosecurity non-compliance helps local authorities minimize exposure risks before contagions spread into broader municipal environments.

Swine and poultry operations face continuous pressure from transboundary diseases such as African Swine Fever (ASF) and Avian Influenza. According to agricultural biosecurity reports, these contagions cause severe financial loss, reduce animal populations, and disrupt municipal meat supplies. Beyond major viral threats, poor biosecurity compliance and substandard farm sanitation practices accelerate pathogen transmission between neighboring farms. Small-scale backyard piggery raisers and commercial facilities remain particularly vulnerable when biosecurity standards and field observations are not systematically recorded.

Background of the Study

According to the Philippine Statistics Authority (PSA, 2023), the livestock and poultry sectors are important sources of food, income, and livelihood for many rural households in the Philippines. However, recurring animal disease outbreaks continue to affect livestock productivity, food security, and the economic stability of farming communities, as reported by the Department of Agriculture–Bureau of Animal Industry (DA-BAI, 2023). The World Organisation for Animal Health (WOAH, 2022) emphasizes the importance of practical veterinary surveillance systems that support the early detection, reporting, and control of animal diseases.

In San Pablo City, Laguna, backyard and commercial swine and poultry farms operate under varying levels of biosecurity, health monitoring, and regulatory compliance. Based on the researchers' needs assessment, which included a structured questionnaire and a key informant interview with personnel from the City Veterinary Office (CVO), common health concerns among local swine include scouring or diarrhea and injuries caused by accidents. The CVO also reported cases of African Swine Fever (ASF) in rural barangays of the city. Poultry farms likewise require monitoring because animal-health concerns, farm sanitation, and compliance with veterinary requirements may affect disease prevention and farm operations.

At present, farmers report suspected animal-health concerns to the CVO through phone calls, text messages, and personal visits. CVO personnel then document reports through Excel spreadsheets, logbooks, and hard-copy files. Because some farm owners initially attempt to treat affected animals independently, reports may reach the CVO one to three days after the first observed signs of illness, which can delay field validation and response.

Upon receipt of a report, CVO personnel conduct a farm visit, assess the condition of the animals and their environment, and collect blood samples when laboratory testing is necessary. When a disease is confirmed, the CVO informs the farm owner and neighboring farms, implements appropriate biosecurity measures, and coordinates the dissemination of alerts through the Association of Barangay Chairmen (ABC) Office. For ASF and other critical cases, the CVO may enforce movement restrictions and establish quarantine and surveillance zones in accordance with its response procedures.

The CVO also monitors farm compliance through inspections of farm facilities, animal conditions, environmental sanitation, and required documents. However, compliance depends partly on whether farm owners follow CVO recommendations and submit the necessary requirements. With limited personnel, the CVO can conduct surveillance activities in at most two barangays per day. The existing manual and dispersed record-keeping methods also make it difficult to maintain updated farm records, identify possible geographic clustering of reported cases, and monitor compliance across farms.

To address these concerns, the researchers developed FarmAlert: A Web-Based Disease Surveillance and Biosecurity Compliance Monitoring System for Swine and Poultry Farms in Rural Barangays of San Pablo City, Laguna. The system provides a centralized cloud database for farm profiles, disease reports, inspection records, and compliance-related information. It also visualizes reported cases and designated 1-kilometer quarantine and 7-kilometer surveillance zones through an interactive GIS map, delivers real-time web and Short Message Service (SMS) emergency advisories, and supports more timely and coordinated veterinary surveillance and response.

Objectives of the Study

General Objective

The main goal of this study is to design and develop FarmAlert: A Web-Based Disease Surveillance and Biosecurity Compliance Monitoring System for Swine and Poultry Farms in Rural Barangays of San Pablo City, Laguna. The system collects, tracks, and organizes animal health reports and biosecurity evaluations online to help veterinary officers respond faster and manage biosecurity risks more effectively.

Specific Objectives

Specifically, the study aims to:
1. Develop a centralized web-based surveillance platform utilizing a three-tier Role-Based Access Control (RBAC) model (City Veterinarian/Admin, CVO Field Inspectors/Staff, and Registered Livestock Farmers) that digitizes the recording, management, and monitoring of livestock disease and biosecurity compliance information to improve veterinary documentation and field reporting.
2. Design a Farm and Biosecurity Management Module to establish baseline data by managing detailed farm profiles, geographic coordinates, registered mobile contact numbers, and swine and poultry population counts, while systematically documenting on-farm compliance with essential biosecurity measures through physical inspections and regulatory documentation evaluations.
3. Integrate an automated surveillance, geospatial mapping, and multi-channel alerting module that computes 1-kilometer quarantine and 7-kilometer surveillance buffer zones using the Haversine formula, generates real-time in-app notifications and localized Farmer Portal advisories, supports administrator-authorized Emergency SMS broadcasts via the Semaphore API, and produces statistical visualizations and geographic hotspot maps for data-driven decision-making.
4. Create a Digital Disease and Biosecurity Reference Library to serve as a standardized resource toolkit for the City Veterinary Office to utilize during agricultural extension programs, helping bridge the farmers' knowledge gap regarding disease symptoms, sanitation, and preventive biosecurity practices.
5. Evaluate the developed system's overall performance in terms of software quality characteristics (such as usability, reliability, performance efficiency, and security) based on the ISO/IEC 25010 software quality standard.
6. Develop a deployment and implementation plan for FarmAlert that specifies the cloud-hosting architecture, user-training procedures, and system-turnover requirements for its effective adoption by the City Veterinary Office of San Pablo City, Laguna.

Purpose and Description

The primary purpose of this study is to design and develop FarmAlert, a web-based disease surveillance and biosecurity compliance monitoring system for swine and poultry farms in rural barangays of San Pablo City, Laguna. The system is intended to centralize farm profiles, reported animal-health concerns, inspection findings, biosecurity observations, and compliance-related records. By replacing fragmented logbooks, spreadsheets, and paper files with an integrated cloud database, FarmAlert aims to support more timely reporting, monitoring, mapping, and veterinary response.

A core purpose of FarmAlert is to establish organized farm baseline information through its Farm and Biosecurity Management Module. The system enables CVO personnel to register farm profiles, including farm location, GPS coordinates, mobile contact numbers, livestock type, and animal population information when available. Maintaining these records helps the CVO identify farms that require immediate attention when a disease concern is reported within a particular barangay or nearby area. The module also records inspection findings related to farm facilities, animal conditions, environmental sanitation, biosecurity practices, required documents, and the farm owner's compliance status.

The system also includes a Disease Reporting, Geospatial Mapping, and Multi-Channel Alert Module to address the difficulty of monitoring reports through manual records and informal communication channels. CVO personnel encode disease reports into a centralized cloud database and visualize their locations through an interactive Leaflet.js map. Whenever an active outbreak is mapped, FarmAlert automatically computes 1-kilometer quarantine and 7-kilometer surveillance buffer zones using the Haversine formula, lists exposed neighboring farms, displays five-tier proximity advisory banners inside the Farmer Portal, and provides an administrator-exclusive Emergency SMS Broadcast feature with GSM-7 160-character credit budgeting and individual recipient selection controls.

In addition, FarmAlert includes a Digital Disease and Biosecurity Reference Library that CVO personnel and registered farmers utilize during farm inspections, field validation, and consultations. The library provides organized information on animal-health concerns, disease signs, biosecurity practices, sanitation measures, and compliance guidance, supporting more consistent communication across rural barangays.

Finally, the project supports the practical adoption of FarmAlert by the CVO through evaluation based on applicable ISO/IEC 25010 software-quality characteristics, including usability, reliability, performance efficiency, and security, alongside a deployment and implementation plan covering cloud-hosting requirements, user-training procedures, and system-turnover requirements.

Significance of the Study

The development of FarmAlert provides a centralized digital solution to replace manual livestock tracking and delayed biosecurity reporting in local veterinary operations. By automating report submissions and consolidating farm records into an interactive dashboard, the system improves field response times and protects local livestock livelihoods.

The City Veterinary Office benefits directly from the platform through modernized administrative record-keeping, centralized farm registries, and executive emergency broadcast controls. Real-time incident response alerts, RADDL diagnostic tracking, and 1-kilometer/7-kilometer geospatial exposure mapping provide executive personnel with immediate indicators needed for data-driven decision-making and rapid disease containment.

For CVO staff, field employees, and livestock inspectors, the system simplifies daily monitoring routines. It eliminates reliance on physical logbooks and local spreadsheets, reducing manual paperwork and streamlining field communication during active disease responses.

Swine and poultry farmers in the rural barangays of San Pablo City benefit directly through the dedicated Farmer Portal and emergency SMS alert integration. Raisers gain immediate awareness whenever an active outbreak occurs within a 1-kilometer quarantine or 7-kilometer surveillance radius of their farm, receive standardized biosecurity guidance from the Disease Library, and can submit preliminary sick-animal reports without waiting for physical office visits.

The student researchers gain direct practical experience in applying software engineering principles, web development techniques, and formal system evaluation standards to solve real-world agricultural problems.

Future researchers can use this study as a foundational reference and practical framework for subsequent projects focused on web-based agricultural surveillance, biosecurity tracking, and automated disease monitoring systems.

Scope and Limitations

FarmAlert is a web-based surveillance and compliance platform specifically designed to digitize livestock disease monitoring and biosecurity inspections for the City Veterinary Office (CVO) of San Pablo City, Laguna. System access is governed by a three-tier Role-Based Access Control (RBAC) architecture providing distinct operational environments for the City Veterinarian (Admin), CVO Field Inspectors (Staff), and Registered Livestock Raisers (Farmer Portal). To uphold data integrity and comply with the Data Privacy Act of 2012 (RA 10173), all user accounts—across administrative, staff, and farmer roles—are restricted to an administrator-authorized Google OAuth email whitelist, supported by co-administrator redundancy with last-active-administrator lockout protection, credentialed session enforcement, and immutable, view-only audit logs.

The platform operates on a centralized cloud database (Supabase PostgreSQL) to manage commercial and backyard swine and poultry farm profiles, GPS coordinates, registered mobile contact numbers, disease reports, and biosecurity compliance evaluations across the rural barangays of San Pablo City. Using Geographic Information System (GIS) mapping powered by Leaflet.js and the Haversine spherical distance formula, FarmAlert visualizes active disease incidents, dynamically projects 1-kilometer Quarantine (Infected) and 7-kilometer Surveillance buffer zones, and automatically flags exposed neighboring farms. For multi-channel alerting, the system combines real-time in-app WebSocket notifications and five-tier Farmer Portal proximity advisories with an administrator-exclusive Emergency SMS Broadcast module integrated with the Semaphore PH SMS API (v4) via a secure Vercel Serverless Function (/api/send-sms.js), featuring GSM-7 160-character credit budgeting and individual recipient selection controls.

The study observes several operational, geographic, and regulatory limitations. First, in terms of geographic and zoning boundaries, FarmAlert is strictly limited to rural and agricultural barangays officially enrolled in the CVO Barangay Masterlist. The system does not serve as a land-use zoning clearance, business licensing, or building permit platform. Consequently, if an individual intends to establish a swine or poultry farm inside a restricted urban or residential barangay where livestock raising is prohibited by municipal zoning ordinances, FarmAlert cannot process self-registration or grant operational legitimacy; enforcement against unauthorized urban livestock operations remains under the jurisdiction of the City Planning and Development Office (CPDO), barangay authorities, and physical CVO inspection.

Second, regarding connectivity, because FarmAlert relies on cloud-hosted services (Vercel and Supabase), users require an active internet connection to access web portals, synchronize records, and load interactive maps; an offline field-sync mode is outside the current scope. Third, with respect to role authority, registered farmers are strictly isolated to the Farmer Portal and Disease Library and cannot view city-wide farm registries, modify other farms' records, or declare outbreaks, while CVO Staff are restricted from system administration, audit logs, and emergency SMS broadcasting. All statutory disease diagnoses, RADDL laboratory confirmations (PCR/ELISA), quarantine declarations, and emergency SMS broadcasts remain the exclusive responsibility of the licensed City Veterinarian.

Fourth, regarding telecommunications integration, outbound emergency SMS delivery via the Semaphore PH API (v4) depends on active prepaid SMS credits, recipient cellular network availability (Globe, Smart, and Dito), valid registered mobile numbers, and compliance with National Telecommunications Commission (NTC) Sender Name registration guidelines under the SIM Registration Act (RA 11934) as maintained by the deploying local government unit. Automated email blasts are excluded from the system scope. Finally, the project excludes hardware integrations, Internet of Things (IoT) sensors, automated environmental monitors, drone imaging, and artificial intelligence diagnostic modules.

Theoretical Framework

[Figure 1.1 Theoretical Foundations]

This study anchors its platform architecture on the integration of epidemiological concepts and information systems theory to support structured livestock disease surveillance. The biological aspect of the framework relies on the Epidemiological Triad, which defines disease occurrence through the interaction between the host, agent, and environment. FarmAlert applies this principle by recording cases among swine and poultry populations while monitoring environmental factors, such as farm biosecurity standards, physical inspection parameters, and environmental sanitation. Complementing this approach, the One Health Framework underlines how early detection in livestock protects local agricultural economies and public health across San Pablo City.

The technological dimension of the framework applies Information Systems Theory through the DeLone & McLean IS Success Model. This model establishes that system effectiveness depends on system quality and information quality. In the context of FarmAlert, system quality represents software reliability, performance efficiency, security, and usability. Information quality refers to the accuracy, completeness, and organization of consolidated veterinary records. These technical elements ensure that automated alert algorithms and surveillance dashboards generate reliable outputs for veterinary authorities.

Combining these theoretical domains establishes the functional foundation of the FarmAlert system. Merging epidemiological surveillance principles with software engineering standards enables the City Veterinary Office to transition from paper-based tracking to a centralized online repository. This integrated structure supports timely data entry, clear spatial visualization, and informed administrative decision-making during disease monitoring operations.

Conceptual Framework

[Figure 1.2 Conceptual Framework — IPO Model]

INPUT:
1. Knowledge Requirements:
   - Livestock Profiles & Farm Registry (with GPS & PH Contact Numbers)
   - CVO Field Disease Surveillance & RADDL Lab Logs
   - Biosecurity Compliance Inspections
   - Standardized Disease Library Parameters
2. Software Requirements:
   - React (Vite) & JavaScript
   - Supabase (PostgreSQL), Auth & WebSockets
   - Leaflet.js (GIS Mapping & Haversine Spatial Computation)
   - Vercel Serverless Functions & Semaphore SMS API v4
   - Google OAuth 2.0 (RBAC Authentication)
3. Hardware & Infrastructure:
   - Personal Computers / Laptops
   - Smartphones / Mobile Devices
   - Active Internet Connection

PROCESS:
Agile Software Development
1. Requirements Gathering
2. Design
3. Development
4. Testing
5. Deployment
6. Review

OUTPUT:
"FarmAlert: A Web-Based Disease Surveillance and Biosecurity Compliance Monitoring System for Swine and Poultry Farms in Rural Barangays of San Pablo City, Laguna"

EVALUATION:
ISO/IEC 25010 Software Quality Evaluation (Feedback loop to Input and Process)

Figure 1.2 illustrates the study's Conceptual Framework utilizing the Input-Process-Output (IPO) model. This diagram outlines the systematic progression of developing the proposed system, FarmAlert.

The Input block is divided into three distinct categories necessary to build the system. First, the Knowledge Requirements serve as the foundational data, consisting of Livestock Profiles and Farm Registry, CVO Field Disease Surveillance Logs, Biosecurity Compliance Inspections, and Standardized Disease Library Parameters. Second, the Software Requirements specify the technology stack, which includes React (Vite) and JavaScript for the frontend, Leaflet.js for interactive GIS mapping, Supabase (PostgreSQL) and WebSockets for database management and real-time communication, Google OAuth 2.0 for role-based authentication, and Vercel Serverless Functions paired with the Semaphore SMS API v4 for secure emergency text dispatching. Third, the Hardware and Infrastructure requirements consist of Personal Computers or Laptops, Smartphones or Mobile Devices for field and farmer access, and an Active Internet Connection to ensure real-time synchronization.

For the Process phase, the framework highlights Agile Software Development as the chosen methodology. This iterative lifecycle follows six stages: (1) Requirements Gathering, (2) Design, (3) Development, (4) Testing, (5) Deployment, and (6) Review. These continuous stages allow the researchers to progressively build and refine the application based on testing results and direct feedback from the intended users, ensuring the system strictly meets the operational needs of the City Veterinary Office.

The Output of this methodology is the fully realized system titled "FarmAlert: A Web-Based Disease Surveillance and Biosecurity Compliance Monitoring System for Swine and Poultry Farms in Rural Barangays of San Pablo City, Laguna." Concluding the framework is the Evaluation phase. As indicated by the feedback arrows returning to the Input and Process blocks, the evaluated output undergoes comprehensive assessment based on ISO/IEC 25010 standards to refine system inputs and development processes until the platform successfully fulfills the objectives of the study.

Definition of Terms

To ensure clarity and provide a better understanding of the concepts discussed in this study, the following technical and veterinary terms are defined conceptually and operationally as they are applied within the context of the FarmAlert system. Conceptual definitions reflect established meanings from authoritative literature, while operational definitions specify how each term is concretely implemented within the platform.

Conceptual Definitions

African Swine Fever / ASF. A highly contagious hemorrhagic viral disease affecting domestic and wild pigs. It is characterized by high fever, loss of appetite, internal hemorrhages, and high mortality rates, posing a severe threat to agricultural economies (World Organisation for Animal Health [WOAH], 2022).

Agile Software Development. An iterative software engineering methodology that emphasizes continuous design, development, testing, and the integration of user feedback throughout the project lifecycle.

Agricultural Extension. The process of applying scientific research and new knowledge to agricultural practices through farmer education, field training, and advisory services provided by veterinary or government experts.

Biosecurity. A strategic and integrated set of preventive physical and management measures designed to reduce the risk of introduction, establishment, and spread of infectious pathogens and biological hazards within livestock populations (Food and Agriculture Organization [FAO], 2021).

Cloud-Hosted Database. A database computing service built and accessed through a cloud platform over the internet, allowing organizations to securely store, manage, and retrieve large volumes of data without maintaining physical on-premise servers.

Geographic Information System / GIS. A computer-based tool designed to capture, store, manipulate, analyze, manage, and visually present all types of spatial and geographical data to identify patterns and support data-driven decision-making (Esri, 2023).

Haversine Formula. A spherical trigonometry equation used to calculate the great-circle distance between two points on a sphere given their latitude and longitude coordinates.

ISO/IEC 25010. An internationally recognized software engineering standard used to evaluate the quality of a software product based on characteristics including functional suitability, reliability, performance efficiency, security, and usability.

Role-Based Access Control / RBAC. A security mechanism that restricts system access and privileges based on the specific roles and responsibilities of individual users within an organization, ensuring data privacy and preventing unauthorized modifications.

Scouring. A clinical veterinary term referring to severe, watery diarrhea in livestock. It is a common symptom of enteric diseases that can lead to rapid dehydration and high mortality if left untreated, serving as a primary syndromic indicator for early disease surveillance (Merck Veterinary Manual, 2022).

Serverless Function. An event-driven cloud backend script executed on demand without managing dedicated server infrastructure, commonly used to protect private API credentials and process secure third-party requests.

SMS Gateway API. A web-based telecommunications service interface that enables software applications to programmatically transmit Short Message Service (SMS) alerts across mobile carrier networks.

WebSocket. A computer communications protocol that provides a continuous, full-duplex communication channel over a single connection, allowing for instant, real-time data transfer between a web browser and a server.

Operational Definitions

Audit Logs. An immutable, view-only accountability feature within FarmAlert that automatically records critical administrative and operational actions—including account authorizations, system setting updates, outbreak declarations, and emergency SMS broadcasts—alongside the acting user, target record, and timestamp.

Biosecurity Compliance Inspections. The specific digital logs within the system where CVO personnel record whether a registered farm has passed physical inspection and documentation requirements.

Disease and Biosecurity Reference Library. An integrated digital repository within FarmAlert containing standardized information on disease symptoms, sanitation protocols, and preventive biosecurity measures utilized by CVO personnel and registered farmers.

Early Warning Alert System. An automated notification mechanism that delivers real-time, in-app WebSocket alerts and five-tier Farmer Portal proximity banners whenever recorded disease cases reach a critical threshold or impact farms within 1-kilometer and 7-kilometer buffer zones.

Emergency SMS Broadcast. The administrator-exclusive alert dispatch module on the Disease Map and SMS Gateway Console (/settings/sms) that transmits GSM-7 compliant (up to 160 characters) Short Message Service (SMS) advisories via the Semaphore API (/api/send-sms.js) to registered mobile numbers of exposed buffer-zone farms, complete with individual recipient selection controls and audit logging.

Farm 360° Dossier. A unified modal interface aggregating comprehensive farm records, including contact details, current livestock population counts, historical disease incidents, and biosecurity inspection ratings, within a single consolidated view.

Farmer Portal. The dedicated, role-restricted client interface that allows verified swine and poultry raisers to review their registered livestock population counts, view five-tier GIS proximity advisories, track the status of their submitted disease reports, and access official biosecurity guidance from the City Veterinary Office.

Farm Registry. The centralized digital database within FarmAlert used to encode, store, and manage ownership profiles, GPS coordinates, registered mobile contact numbers, and livestock population counts of commercial and backyard farms in rural barangays.

Geospatial Mapping. An interactive map feature powered by Leaflet.js and the Haversine formula that renders geographical pins for registered farms, highlights reported incidents across rural barangays, projects concentric containment rings, and lists exposed neighboring farms with direct geographic focusing navigation.

Quarantine Zone (Infected Zone). The strict 1-kilometer radius boundary circle dynamically projected on the map around an active, laboratory-confirmed disease epicenter to guide physical movement restrictions under DA-BAI containment guidelines.

RADDL (Regional Animal Disease Diagnostic Laboratory). The official Department of Agriculture testing laboratory in Lipa City, Batangas, whose diagnostic laboratory confirmations (PCR and ELISA positive/negative results) are recorded in FarmAlert before a suspected incident can legally escalate to a confirmed outbreak.

Role-Based Access Control / RBAC. A hierarchical access control structure dividing system functionality into executive governance (City Veterinarian/Admin, including Co-Admin redundancy and SMS broadcasting), field and laboratory data entry (CVO Staff/Inspectors), and farm-scoped reporting and advisory access (Registered Farmers).

Surveillance Zone. The 7-kilometer radius geographical boundary automatically mapped around a confirmed disease epicenter. It aids CVO personnel in monitoring potential vector transmission, assessing exposure risk, and conducting targeted surveillance across neighboring swine and poultry farms within surrounding barangays.

Web-Based Platform. The cloud-hosted FarmAlert application architecture (deployed on Vercel and Supabase), requiring no local software installation and accessible to CVO personnel and farmers through standard desktop and mobile web browsers.

Whitelist Authentication. An identity and access control mechanism that restricts system login strictly to administrator-authorized Google accounts across all three roles (City Veterinarian/Admin, CVO Staff, and Registered Farmers), preventing unauthorized external entities from accessing confidential municipal veterinary records and diagnostic data.
