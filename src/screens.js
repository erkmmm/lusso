import { lazy } from 'react';
import { createScreenLoader } from './lib/screenLoading';

// Heavy routes are independent of the first screen. Declare the imports at
// module scope so React keeps their identity through shell and data updates.
const loadProjectWorkspace = createScreenLoader(() => import('./pages/ProjectWorkspace.jsx'));
export const ProjectWorkspace = lazy(loadProjectWorkspace);
export const Activity = lazy(createScreenLoader(() => import('./pages/Activity.jsx')));
export const Accounts = lazy(createScreenLoader(() => import('./pages/Accounts.jsx')));
const loadJobs = createScreenLoader(() => import('./pages/Jobs.jsx'));
export const Jobs = lazy(loadJobs);
export const JobTakeoff = lazy(createScreenLoader(() => import('./pages/JobTakeoff.jsx')));
export const ContentQueue = lazy(createScreenLoader(() => import('./pages/ContentQueue.jsx')));
export const Content = lazy(createScreenLoader(() => import('./pages/Content.jsx')));
export const Campaigns = lazy(createScreenLoader(() => import('./pages/Campaigns.jsx')));
export const GrowthPlan = lazy(createScreenLoader(() => import('./pages/GrowthPlan.jsx')));
export const InstallView = lazy(createScreenLoader(() => import('./pages/InstallView.jsx')));
const loadCustomers = createScreenLoader(() => import('./pages/Customers.jsx'));
export const Customers = lazy(loadCustomers);
export const MissingContactDetails = lazy(createScreenLoader(() => import('./pages/MissingContactDetails.jsx')));
export const DuplicateCustomers = lazy(createScreenLoader(() => import('./pages/DuplicateCustomers.jsx')));
export const CustomerProfile = lazy(createScreenLoader(() => import('./pages/CustomerProfile.jsx')));
export const MeasureSheets = lazy(createScreenLoader(() => import('./pages/MeasureSheets.jsx')));
export const NewMeasureSheet = lazy(createScreenLoader(() => import('./pages/NewMeasureSheet.jsx')));
export const MeasureSheetView = lazy(createScreenLoader(() => import('./pages/MeasureSheetView.jsx')));
export const PurchaseOrder = lazy(createScreenLoader(() => import('./pages/PurchaseOrder.jsx')));
export const PurchaseOrderView = lazy(createScreenLoader(() => import('./pages/PurchaseOrderView.jsx')));
export const PurchaseOrders = lazy(createScreenLoader(() => import('./pages/PurchaseOrders.jsx')));
export const ImportMeasureSheet = lazy(createScreenLoader(() => import('./pages/ImportMeasureSheet.jsx')));
export const Installers = lazy(createScreenLoader(() => import('./pages/Installers.jsx')));
export const InstallerProfile = lazy(createScreenLoader(() => import('./pages/InstallerProfile.jsx')));
export const InstallationCalendar = lazy(createScreenLoader(() => import('./pages/InstallationCalendar.jsx')));
export const InstallResponse = lazy(createScreenLoader(() => import('./pages/InstallResponse.jsx')));
export const Settings = lazy(createScreenLoader(() => import('./pages/Settings.jsx')));
export const ImportQuotes = lazy(createScreenLoader(() => import('./pages/ImportQuotes.jsx')));
export const QuoteBuilder = lazy(createScreenLoader(() => import('./pages/QuoteBuilder.jsx')));
export const QuoteView = lazy(createScreenLoader(() => import('./pages/QuoteView.jsx')));
export const CustomerQuotePage = lazy(createScreenLoader(() => import('./pages/CustomerQuotePage.jsx')));
export const ImportContacts = lazy(createScreenLoader(() => import('./pages/ImportContacts.jsx')));
export const ImportHistory = lazy(createScreenLoader(() => import('./pages/ImportHistory.jsx')));
export const PricedItems = lazy(createScreenLoader(() => import('./pages/PricedItems.jsx')));
export const ProductDocs = lazy(createScreenLoader(() => import('./pages/ProductDocs.jsx')));
export const SheetRecovery = lazy(createScreenLoader(() => import('./pages/SheetRecovery.jsx')));
export const ImportSupplierPDF = lazy(createScreenLoader(() => import('./pages/ImportSupplierPDF.jsx')));
export const ImportTrackPrices = lazy(createScreenLoader(() => import('./pages/ImportTrackPrices.jsx')));
export const ImportHub = lazy(createScreenLoader(() => import('./pages/ImportHub.jsx')));
export const Employees = lazy(createScreenLoader(() => import('./pages/Employees.jsx')));
export const EmployeeProfile = lazy(createScreenLoader(() => import('./pages/EmployeeProfile.jsx')));
export const QuoteFromJob = lazy(createScreenLoader(() => import('./pages/QuoteFromJob.jsx')));
export const LussoGPT = lazy(createScreenLoader(() => import('./pages/LussoGPT.jsx')));
export const QuoteAssistant = lazy(createScreenLoader(() => import('./pages/QuoteAssistant.jsx')));
export const OpeningReview = lazy(createScreenLoader(() => import('./pages/OpeningReview.jsx')));
const loadNewJob = createScreenLoader(() => import('./pages/NewJob.jsx'));
export const NewJob = lazy(loadNewJob);
export const Inbox = lazy(createScreenLoader(() => import('./pages/Inbox.jsx')));
export const Reviews = lazy(createScreenLoader(() => import('./pages/Reviews.jsx')));


// Core screens for work on site. Warm them only after the first view has
// loaded, without pulling in unrelated screens such as imports or marketing.
export const fieldScreenLoaders = [loadJobs, loadProjectWorkspace, loadNewJob, loadCustomers];

export const LeadSources = lazy(createScreenLoader(() => import('./pages/LeadSources.jsx')));
