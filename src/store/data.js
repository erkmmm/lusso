import { DEFAULT_FOLLOW_UP_PRESETS } from '../lib/quoteFollowUp';
import {hasUncheckedPlanSize} from '../lib/measureSheetSource';
import {DEFAULT_QUOTE_DELIVERY_SMS} from '../lib/quoteSms';
import {quoteReference} from '../lib/quoteVersions';
import {projectTitle,canAdvanceProject,hasRecordedMeasurements,QUOTE_VIEWED_PROJECT_STATUS} from '../lib/projectLifecycle';
import {arrangeOpenings,arrangePlan} from '../lib/planOpeningActions';
import {isTestQuote,canDeleteDraftQuote} from '../lib/projectWorkspace';
import {quoteGst} from '../lib/quoteGst';
import { planUpdate, editOpening, isScopePlaceholder, OPENING_FIELDS } from '../lib/openingWorkflow';
import { v4 as uuidv4 } from 'uuid';
import { customerQuoteAddressUpdates,projectQuoteAddressUpdates } from '../lib/customerQuoteAddress';
import { withMotorisationAccessories, resolveAccessoryPresets } from '../lib/motorisationAccessories';
import { quoteSelectedIds } from '../lib/quoteSelection';
import { lsGet, lsSet, lsVersion } from './storage';
import { recordSheetVersion } from '../lib/sheetJournal';
import { db, fromDb, batchUpsertCustomers, batchUpsertPricedItems, hydrateFromSupabase } from './db';
import { supabase } from '../lib/supabase';
import { removeTakeoffPlans, removeTakeoffPhotos } from '../lib/takeoffStorage';
import { removeQuotePlan } from '../lib/quotePlanStorage';
import { mergeCurtainRates } from '../lib/curtainCalc';
import { OPERATION_WORDS, FABRIC_WORDS, operationKey } from '../lib/describeLine';

// ─── Seed data ────────────────────────────────────────────────────────────────

const SEED_CUSTOMERS = [
  {
    id: 'cust-1',
    name: 'Sarah Mitchell',
    phone: '0412 345 678',
    email: 'sarah.mitchell@email.com',
    address: '14 Rosewood Drive, Brighton VIC 3186',
    billingAddress: '14 Rosewood Drive, Brighton VIC 3186',
    preferredContact: 'Email',
    notes: 'Prefers morning appointments',
    createdAt: '2025-03-10T09:00:00.000Z',
    updatedAt: '2025-04-15T14:30:00.000Z',
  },
  {
    id: 'cust-2',
    name: 'James & Karen Thornton',
    phone: '0423 456 789',
    email: 'jkthornton@gmail.com',
    address: '7 Harbour View Crescent, Mosman NSW 2088',
    billingAddress: '7 Harbour View Crescent, Mosman NSW 2088',
    preferredContact: 'Phone',
    notes: 'New build — access via site foreman Derek (0400 111 222)',
    createdAt: '2025-03-22T10:00:00.000Z',
    updatedAt: '2025-04-20T09:15:00.000Z',
  },
  {
    id: 'cust-3',
    name: 'Priya Sharma',
    phone: '0434 567 890',
    email: 'priya.sharma@hotmail.com',
    address: '3/42 Park Street, South Yarra VIC 3141',
    billingAddress: '3/42 Park Street, South Yarra VIC 3141',
    preferredContact: 'SMS',
    notes: '',
    createdAt: '2025-04-01T11:30:00.000Z',
    updatedAt: '2025-04-25T16:00:00.000Z',
  },
];

const SEED_JOBS = [
  {
    id: 'job-1',
    customerId: 'cust-1',
    jobNumber: 'LUS-0001',
    title: 'Brighton Residence – Full Window Treatment',
    status: 'Quoted',
    assignedStaff: 'Alex Chen',
    measureDate: '2025-04-10',
    quoteDueDate: '2025-04-17',
    installDate: '2025-05-12',
    urgency: 'Normal',
    accessInstructions: 'Key under mat at front door',
    parkingNotes: 'Street parking available on Rosewood Drive',
    siteConditionNotes: 'New plaster — protect floors',
    internalNotes: 'Customer wants premium fabrics only',
    createdAt: '2025-04-10T09:30:00.000Z',
    updatedAt: '2025-04-15T14:30:00.000Z',
  },
  {
    id: 'job-2',
    customerId: 'cust-2',
    jobNumber: 'LUS-0002',
    title: 'Mosman New Build – All Rooms',
    status: 'Measure Booked',
    assignedStaff: 'Jordan Lee',
    measureDate: '2025-05-08',
    quoteDueDate: '2025-05-15',
    installDate: null,
    urgency: 'High',
    accessInstructions: 'Contact site foreman Derek on 0400 111 222',
    parkingNotes: 'Construction site parking on Harbour View',
    siteConditionNotes: 'Under construction — hard hat required',
    internalNotes: 'Builder wants all blinds installed before handover June 1',
    createdAt: '2025-04-20T10:00:00.000Z',
    updatedAt: '2025-04-20T10:00:00.000Z',
  },
  {
    id: 'job-3',
    customerId: 'cust-3',
    jobNumber: 'LUS-0003',
    title: 'South Yarra Apartment – Bedroom & Living',
    status: 'Approved',
    assignedStaff: 'Alex Chen',
    measureDate: '2025-04-22',
    quoteDueDate: '2025-04-29',
    installDate: '2025-05-20',
    urgency: 'Normal',
    accessInstructions: 'Buzz unit 3 on intercom',
    parkingNotes: 'Paid parking on Park Street',
    siteConditionNotes: 'Apartment — no outdoor access',
    internalNotes: '',
    createdAt: '2025-04-22T11:30:00.000Z',
    updatedAt: '2025-04-28T09:00:00.000Z',
  },
  {
    id: 'job-4',
    customerId: 'cust-1',
    jobNumber: 'LUS-0004',
    title: 'Brighton Residence – Outdoor Awning',
    status: 'New Enquiry',
    assignedStaff: 'Jordan Lee',
    measureDate: null,
    quoteDueDate: null,
    installDate: null,
    urgency: 'Low',
    accessInstructions: '',
    parkingNotes: '',
    siteConditionNotes: '',
    internalNotes: 'Follow up call needed',
    createdAt: '2025-05-01T08:00:00.000Z',
    updatedAt: '2025-05-01T08:00:00.000Z',
  },
  {
    id: 'job-5',
    customerId: 'cust-2',
    jobNumber: 'LUS-0005',
    title: 'Mosman – Office Roller Blinds',
    status: 'Ordered',
    assignedStaff: 'Sam Russo',
    measureDate: '2025-03-15',
    quoteDueDate: '2025-03-22',
    installDate: '2025-05-28',
    urgency: 'Normal',
    accessInstructions: 'Business hours only, ask for Karen',
    parkingNotes: 'Loading dock on side street',
    siteConditionNotes: 'Open plan office',
    internalNotes: 'Ordered from Luxaflex — ETA 3 weeks',
    createdAt: '2025-03-15T13:00:00.000Z',
    updatedAt: '2025-05-01T11:00:00.000Z',
  },
];

const SEED_MEASURE_SHEETS = [
  {
    id: 'ms-1',
    jobId: 'job-1',
    customerId: 'cust-1',
    status: 'Submitted',
    measureDate: '2025-04-10',
    measurer: 'Alex Chen',
    lineItems: [
      {
        id: 'li-1', location: 'Master Bedroom', productTypeId: 'pt-1', productNameSnapshot: 'Curtain',
        quantity: 1, widthMm: 3200, dropMm: 2450, fabricColour: 'White Linen Sheer',
        control: 'Left', returnSide: 'N/A', motorSide: 'N/A', fixing: 'Ceiling',
        heading: 'Wave Fold', attachedLining: false, liningFabricColour: '',
        hem: 'N/A', trackBaseBarColour: 'Off White', baseBarType: '', chainColour: '', notes: '200% fullness', sortOrder: 0,
      },
      {
        id: 'li-2', location: 'Master Bedroom', productTypeId: 'pt-2', productNameSnapshot: 'Roller Blind',
        quantity: 1, widthMm: 3200, dropMm: 2450, fabricColour: 'Midnight Grey',
        control: 'Right', returnSide: 'N/A', motorSide: 'N/A', fixing: 'Ceiling',
        heading: '', attachedLining: false, liningFabricColour: '',
        hem: 'Chain Weight', trackBaseBarColour: 'Black', baseBarType: 'D30 Bump', chainColour: 'Black', notes: 'Behind curtain rod', sortOrder: 1,
      },
      {
        id: 'li-3', location: 'Living Room', productTypeId: 'pt-1', productNameSnapshot: 'Curtain',
        quantity: 1, widthMm: 4800, dropMm: 2700, fabricColour: 'Natural Sheer',
        control: 'Right', returnSide: 'N/A', motorSide: 'N/A', fixing: 'Ceiling',
        heading: 'Wave Fold', attachedLining: false, liningFabricColour: '',
        hem: 'N/A', trackBaseBarColour: 'White', baseBarType: '', chainColour: '', notes: 'Floor to ceiling. Double rod for future blockout.', sortOrder: 2,
      },
    ],
    createdAt: '2025-04-10T09:30:00.000Z',
    updatedAt: '2025-04-10T11:00:00.000Z',
  },
  {
    id: 'ms-2',
    jobId: 'job-3',
    customerId: 'cust-3',
    status: 'Submitted',
    measureDate: '2025-04-22',
    measurer: 'Alex Chen',
    lineItems: [
      {
        id: 'li-4', location: 'Bedroom', productTypeId: 'pt-2', productNameSnapshot: 'Roller Blind',
        quantity: 2, widthMm: 1800, dropMm: 2100, fabricColour: 'Coastal White',
        control: 'Right', returnSide: 'N/A', motorSide: 'N/A', fixing: 'Reveal',
        heading: '', attachedLining: false, liningFabricColour: '',
        hem: 'Chain Weight', trackBaseBarColour: 'White', baseBarType: 'D30 Bump', chainColour: 'White', notes: '', sortOrder: 0,
      },
      {
        id: 'li-5', location: 'Living Room', productTypeId: 'pt-1', productNameSnapshot: 'Curtain',
        quantity: 1, widthMm: 3600, dropMm: 2600, fabricColour: 'Silver Sheer',
        control: 'Left', returnSide: 'Left', motorSide: 'Left', fixing: 'Ceiling',
        heading: 'Wave Fold', attachedLining: false, liningFabricColour: '',
        hem: 'N/A', trackBaseBarColour: 'Anodised', baseBarType: '', chainColour: '', notes: 'Motorised. Check wall bracket strength.', sortOrder: 1,
      },
    ],
    createdAt: '2025-04-22T11:30:00.000Z',
    updatedAt: '2025-04-22T13:00:00.000Z',
  },
];

const SEED_ACTIVITY = [
  { id: 'act-1', jobId: 'job-1', type: 'status_change', message: 'Status changed to Quoted', user: 'Alex Chen', createdAt: '2025-04-15T14:30:00.000Z' },
  { id: 'act-2', jobId: 'job-1', type: 'measure_created', message: 'Measure sheet created', user: 'Alex Chen', createdAt: '2025-04-10T09:30:00.000Z' },
  { id: 'act-3', jobId: 'job-3', type: 'status_change', message: 'Status changed to Approved', user: 'Alex Chen', createdAt: '2025-04-28T09:00:00.000Z' },
  { id: 'act-4', jobId: 'job-3', type: 'measure_created', message: 'Measure sheet created', user: 'Alex Chen', createdAt: '2025-04-22T11:30:00.000Z' },
  { id: 'act-5', jobId: 'job-5', type: 'status_change', message: 'Status changed to Ordered', user: 'Sam Russo', createdAt: '2025-05-01T11:00:00.000Z' },
  { id: 'act-6', jobId: 'job-2', type: 'job_created', message: 'Job created', user: 'Jordan Lee', createdAt: '2025-04-20T10:00:00.000Z' },
];

const SEED_STAFF = [
  { id: 'staff-1', name: 'Alex Chen', role: 'Salesperson', email: 'alex@lusso.com.au' },
  { id: 'staff-2', name: 'Jordan Lee', role: 'Measurer', email: 'jordan@lusso.com.au' },
  { id: 'staff-3', name: 'Sam Russo', role: 'Office Staff', email: 'sam@lusso.com.au' },
  { id: 'staff-4', name: 'Mia Torres', role: 'Installer', email: 'mia@lusso.com.au' },
  { id: 'staff-5', name: 'Admin', role: 'Admin', email: 'admin@lusso.com.au' },
];

const SEED_INSTALLERS = [
  {
    id: 'ins-1',
    name: 'Marco Ferretti',
    businessName: 'Ferretti Blinds & Curtains',
    email: 'marco@ferrettiblinds.com.au',
    phone: '0411 222 333',
    serviceAreas: 'Eastern Suburbs, Inner West, CBD',
    servicesOffered: ['Curtain installation', 'Roller blind installation', 'Track installation', 'Warranty work'],
    availabilityNotes: 'Mon–Fri 7am–4pm. Saturdays on request.',
    internalNotes: 'Reliable, quality work. Preferred for premium jobs.',
    isActive: true,
    createdAt: '2025-01-15T09:00:00.000Z',
    updatedAt: '2025-01-15T09:00:00.000Z',
  },
  {
    id: 'ins-2',
    name: 'Dave Nguyen',
    businessName: 'Nguyen Installations',
    email: 'dave@nguyeninstall.com.au',
    phone: '0422 333 444',
    serviceAreas: 'Northern Suburbs, North Shore, Lower North Shore',
    servicesOffered: ['Roller blind installation', 'External blind service', 'Repairs', 'Site inspection'],
    availabilityNotes: 'Mon–Sat, flexible hours.',
    internalNotes: 'Great for blinds. Not experienced with complex curtain tracks.',
    isActive: true,
    createdAt: '2025-02-01T09:00:00.000Z',
    updatedAt: '2025-02-01T09:00:00.000Z',
  },
  {
    id: 'ins-3',
    name: 'Sarah Kowalski',
    businessName: 'SK Install Co.',
    email: 'sarah@skinstall.com.au',
    phone: '0433 444 555',
    serviceAreas: 'South Sydney, Sutherland Shire, St George',
    servicesOffered: ['Curtain installation', 'Shutter installation', 'Track installation', 'Warranty work', 'Repairs'],
    availabilityNotes: 'Tues–Sat only. No Sundays.',
    internalNotes: 'Great attention to detail. Slight premium on pricing.',
    isActive: true,
    createdAt: '2025-03-10T09:00:00.000Z',
    updatedAt: '2025-03-10T09:00:00.000Z',
  },
  {
    id: 'ins-4',
    name: 'Ben Carlisle',
    businessName: 'Carlisle Trade Services',
    email: 'ben@carlisletrade.com.au',
    phone: '0444 555 666',
    serviceAreas: 'Western Suburbs, Hills District, Parramatta',
    servicesOffered: ['Roller blind installation', 'Curtain installation', 'External blind service', 'Remove existing tracks'],
    availabilityNotes: 'Mon–Fri only.',
    internalNotes: 'Currently on reduced capacity — confirm availability before sending.',
    isActive: false,
    createdAt: '2025-04-01T09:00:00.000Z',
    updatedAt: '2025-04-20T09:00:00.000Z',
  },
];

const SEED_INSTALL_REQUESTS = [
  {
    id: 'ireq-1',
    jobId: 'job-3',
    installerId: 'ins-1',
    proposedDate: '2025-05-20',
    arrivalTime: '8:00 AM',
    expectedDuration: '3 hours',
    serviceRequired: 'Install 2 × Blockout Roller Blind, Install 1 × Sheer Curtain',
    productSummary: 'Bedroom: 2× Blockout Roller Blind (1800×2100mm, Recess Fit, Right). Living Room: 1× Sheer Curtain (3600×2600mm, Ceiling Fix, Motorised).',
    siteNotes: 'Buzz unit 3 on intercom',
    parkingNotes: 'Paid parking on Park Street',
    accessNotes: 'Buzz unit 3 on intercom',
    pickupType: 'Pickup from one supplier',
    pickupLocations: [
      {
        id: 'pkl-1',
        locationName: 'Luxaflex Melbourne',
        address: '45 Trade Park Drive, Tullamarine VIC 3043',
        contactPerson: 'Tony Walsh',
        contactPhone: '03 9335 1200',
        pickupDate: '2025-05-19',
        pickupTime: '9:00 AM',
        productsToCollect: '2× Blockout Roller Blind (Coastal White, 1800×2100mm), 1× Motorised Sheer Track',
        orderReference: 'LUX-88231',
        pickupNotes: 'Call ahead — loading dock at rear. Bring trolley.',
      },
    ],
    installationNotes: 'Motorised track requires power point check before install.',
    status: 'Accepted',
    secureAcceptToken: 'tok-accept-ireq-1',
    secureDeclineToken: 'tok-decline-ireq-1',
    sentAt: '2025-05-01T10:00:00.000Z',
    respondedAt: '2025-05-01T14:30:00.000Z',
    responseComment: 'Confirmed. Will bring motorised track hardware.',
    createdBy: 'Alex Chen',
    assignedSalesperson: 'Alex Chen',
    suburb: 'South Yarra',
    revealFullDetails: true,
    createdAt: '2025-05-01T09:00:00.000Z',
    updatedAt: '2025-05-01T14:30:00.000Z',
  },
  {
    id: 'ireq-2',
    jobId: 'job-1',
    installerId: 'ins-1',
    proposedDate: '2025-05-12',
    arrivalTime: '9:00 AM',
    expectedDuration: '4 hours',
    serviceRequired: 'Install 1 × Sheer Curtain, Install 1 × Blockout Roller Blind, Install 1 × Sheer Curtain',
    productSummary: 'Master Bedroom: 1× Sheer Curtain Wave fold (3200×2450mm). Master Bedroom: 1× Blockout Roller Blind (3200×2450mm). Living Room: 1× Sheer Curtain Wave fold (4800×2700mm).',
    siteNotes: 'New plaster — protect floors',
    parkingNotes: 'Street parking on Rosewood Drive',
    accessNotes: 'Key under mat at front door',
    pickupType: 'Pickup from multiple suppliers',
    pickupLocations: [
      {
        id: 'pkl-2',
        locationName: 'Lusso Warehouse',
        address: '12 Commerce Drive, Campbellfield VIC 3061',
        contactPerson: 'Sam Russo',
        contactPhone: '03 9000 1234',
        pickupDate: '2025-05-12',
        pickupTime: '7:30 AM',
        productsToCollect: '1× Blockout Roller Blind (Midnight Grey, 3200×2450mm), track hardware',
        orderReference: 'LUS-WH-0042',
        pickupNotes: 'Items staged near roller door 2. Sign the pickup sheet.',
      },
      {
        id: 'pkl-3',
        locationName: 'Kresta Brighton',
        address: '220 Bay Street, Brighton VIC 3186',
        contactPerson: 'Lisa',
        contactPhone: '03 9592 4400',
        pickupDate: '2025-05-12',
        pickupTime: '8:30 AM',
        productsToCollect: '2× Sheer Curtain panels (Natural Sheer, Wave fold)',
        orderReference: 'KRE-7741',
        pickupNotes: 'Items will be wrapped and ready at front desk.',
      },
    ],
    installationNotes: 'Customer wants wave fold headers only. Double-check rod clearance in Living Room.',
    status: 'Sent',
    secureAcceptToken: 'tok-accept-ireq-2',
    secureDeclineToken: 'tok-decline-ireq-2',
    sentAt: '2025-05-02T09:00:00.000Z',
    respondedAt: null,
    responseComment: '',
    createdBy: 'Alex Chen',
    assignedSalesperson: 'Alex Chen',
    suburb: 'Brighton',
    revealFullDetails: false,
    createdAt: '2025-05-02T09:00:00.000Z',
    updatedAt: '2025-05-02T09:00:00.000Z',
  },
];

const SEED_NOTIFICATIONS = [
  {
    id: 'notif-1',
    jobId: 'job-3',
    installRequestId: 'ireq-1',
    type: 'install_accepted',
    title: 'Installation Accepted',
    message: 'Marco Ferretti accepted the installation for Priya Sharma (LUS-0003) on 20 May 2025.',
    isRead: false,
    createdAt: '2025-05-01T14:30:00.000Z',
  },
];

const SEED_PRODUCT_TYPES = [
  { id: 'pt-1',  name: 'Curtain',              slug: 'curtain',               isActive: true, sortOrder: 1,  createdAt: '2025-01-01T00:00:00.000Z', updatedAt: '2025-01-01T00:00:00.000Z' },
  { id: 'pt-2',  name: 'Roller Blind',          slug: 'roller-blind',          isActive: true, sortOrder: 2,  createdAt: '2025-01-01T00:00:00.000Z', updatedAt: '2025-01-01T00:00:00.000Z' },
  { id: 'pt-3',  name: 'Dual Roller Blind',     slug: 'dual-roller-blind',     isActive: true, sortOrder: 3,  createdAt: '2025-01-01T00:00:00.000Z', updatedAt: '2025-01-01T00:00:00.000Z' },
  { id: 'pt-4',  name: 'Roman Blind',           slug: 'roman-blind',           isActive: true, sortOrder: 4,  createdAt: '2025-01-01T00:00:00.000Z', updatedAt: '2025-01-01T00:00:00.000Z' },
  { id: 'pt-5',  name: 'Venetian Blind',        slug: 'venetian-blind',        isActive: true, sortOrder: 5,  createdAt: '2025-01-01T00:00:00.000Z', updatedAt: '2025-01-01T00:00:00.000Z' },
  { id: 'pt-6',  name: 'Shutter',               slug: 'shutter',               isActive: true, sortOrder: 6,  createdAt: '2025-01-01T00:00:00.000Z', updatedAt: '2025-01-01T00:00:00.000Z' },
  { id: 'pt-7',  name: 'Pleated Blind',         slug: 'pleated-blind',         isActive: true, sortOrder: 7,  createdAt: '2025-01-01T00:00:00.000Z', updatedAt: '2025-01-01T00:00:00.000Z' },
  { id: 'pt-8',  name: 'External Blind',        slug: 'external-blind',        isActive: true, sortOrder: 8,  createdAt: '2025-01-01T00:00:00.000Z', updatedAt: '2025-01-01T00:00:00.000Z' },
  { id: 'pt-9',  name: 'Internal Glidescreen',  slug: 'internal-glidescreen',  isActive: true, sortOrder: 9,  createdAt: '2025-01-01T00:00:00.000Z', updatedAt: '2025-01-01T00:00:00.000Z' },
  { id: 'pt-10', name: 'Pelmet',                slug: 'pelmet',                isActive: true, sortOrder: 10, createdAt: '2025-01-01T00:00:00.000Z', updatedAt: '2025-01-01T00:00:00.000Z' },
  { id: 'pt-11', name: 'Cellular Blind',        slug: 'cellular-blind',        isActive: true, sortOrder: 11, createdAt: '2025-01-01T00:00:00.000Z', updatedAt: '2025-01-01T00:00:00.000Z' },
  { id: 'pt-12', name: 'Awning',                slug: 'awning',                isActive: true, sortOrder: 12, createdAt: '2025-01-01T00:00:00.000Z', updatedAt: '2025-01-01T00:00:00.000Z' },
];

// ─── Storage helpers ──────────────────────────────────────────────────────────
// Large values are LZ-compressed via the shared codec so the full dataset
// (incl. imported quote history) fits within the localStorage quota.

const get = (key) => lsGet(key);

const set = (key, value) => {
  lsSet(key, value);
  window.dispatchEvent(new CustomEvent('lusso:data-changed', { detail: { key } }));
};

// Standard init: only seeds if key is null/undefined (not empty array)
const initIfEmpty = (key, seed) => {
  if (!get(key)) set(key, seed);
};

// Config init: also reseeds if the array is empty (handles Supabase wipe of reference data)
const initConfigTable = (key, seed) => {
  const existing = get(key);
  if (!existing || (Array.isArray(existing) && existing.length === 0)) set(key, seed);
};

export const initStore = () => {
  // When Supabase is configured this is a cloud app — do NOT seed business
  // records with demo data. Real records come from Supabase via hydration.
  // When Supabase is not configured (offline/demo build) use seed data.
  const cloud = Boolean(supabase);
  const empty = [];

  initIfEmpty('lusso_customers',       cloud ? empty : SEED_CUSTOMERS);
  initIfEmpty('lusso_jobs',            cloud ? empty : SEED_JOBS);
  initIfEmpty('lusso_measure_sheets',  cloud ? empty : SEED_MEASURE_SHEETS);
  initIfEmpty('lusso_installers',      cloud ? empty : SEED_INSTALLERS);
  initIfEmpty('lusso_install_requests',cloud ? empty : SEED_INSTALL_REQUESTS);
  initIfEmpty('lusso_staff',           cloud ? empty : SEED_STAFF);
  initIfEmpty('lusso_notifications',   cloud ? empty : SEED_NOTIFICATIONS);

  // Activity log is localStorage-only (not synced to Supabase)
  initIfEmpty('lusso_activity', SEED_ACTIVITY);

  // Job counter — set a safe default (hydration will raise it if Supabase has higher)
  initIfEmpty('lusso_job_counter', 0);

  // Product types: reseed if empty (config data synced from Supabase on hydration)
  initConfigTable('lusso_product_types', cloud ? empty : SEED_PRODUCT_TYPES);

  // Schema v2: new margin-based pricing fields.
  if (localStorage.getItem('lusso_schema_version') !== '2') {
    // Preserve any quotes still queued to sync — the schema bump must NEVER
    // delete records that haven't reached the cloud yet (they'd be lost, since
    // hydrate can't re-pull what was never pushed). Synced quotes are safe to
    // drop; hydrate re-fetches them fresh.
    try {
      const pend = get('lusso_pending_sync') || {};
      const pendingQuoteIds = new Set(Object.keys(pend.quotes || {}));
      if (pendingQuoteIds.size) {
        const keep = (get('lusso_quotes') || []).filter(q => pendingQuoteIds.has(q.id));
        if (keep.length) set('lusso_quotes', keep); else localStorage.removeItem('lusso_quotes');
      } else {
        localStorage.removeItem('lusso_quotes');
      }
    } catch { localStorage.removeItem('lusso_quotes'); }
    localStorage.removeItem('lusso_saved_items');
    localStorage.removeItem('lusso_quote_counter');
    localStorage.removeItem('lusso_quote_settings');
    localStorage.setItem('lusso_schema_version', '2');
  }

  // One-time repair: a camel/snake round-trip bug stored the quote GST flag as
  // `includesGst` (lowercase tail) on any synced quote, so `includesGST` read
  // undefined — hiding the GST breakdown line and (for GST-free quotes) letting
  // GST be re-applied. Normalise existing local quotes to the correct key.
  if (localStorage.getItem('lusso_quote_gst_casing_fixed') !== '1') {
    try {
      const qs = get('lusso_quotes') || [];
      let changed = false;
      qs.forEach(q => {
        if (q && q.includesGST === undefined && q.includesGst !== undefined) {
          q.includesGST = q.includesGst;
          delete q.includesGst;
          changed = true;
        }
      });
      if (changed) set('lusso_quotes', qs);
      localStorage.setItem('lusso_quote_gst_casing_fixed', '1');
    } catch { /* best-effort */ }
  }

  // One-time repair: imports used to write track/rail colour to the legacy
  // `trackBaseBarColour` field, which the measure-sheet editor doesn't read — so
  // the value was invisible and uneditable (though it still printed). Surface it
  // by moving it to the canonical `trackColour` where that's empty.
  if (localStorage.getItem('lusso_ms_track_colour_fixed') !== '1') {
    try {
      const sheets = get('lusso_measure_sheets') || [];
      let changed = false;
      sheets.forEach(s => {
        (s.lineItems || []).forEach(li => {
          if (li && li.trackBaseBarColour && !li.trackColour) {
            li.trackColour = li.trackBaseBarColour;
            li.trackBaseBarColour = '';
            changed = true;
          }
        });
      });
      if (changed) set('lusso_measure_sheets', sheets);
      localStorage.setItem('lusso_ms_track_colour_fixed', '1');
    } catch { /* best-effort */ }
  }

  initIfEmpty('lusso_quotes',          cloud ? empty : SEED_QUOTES);
  initIfEmpty('lusso_quote_counter',   0);
  initIfEmpty('lusso_saved_items',     cloud ? empty : SEED_SAVED_ITEMS);
  initIfEmpty('lusso_quote_templates', cloud ? empty : SEED_QUOTE_TEMPLATES);
  initIfEmpty('lusso_quote_settings',  DEFAULT_QUOTE_SETTINGS);
  initIfEmpty('lusso_employees',       cloud ? empty : SEED_EMPLOYEES);
  initIfEmpty('lusso_tasks',           cloud ? empty : SEED_TASKS);
  initIfEmpty('lusso_calendar_events', empty); // always empty — user-created only
};

// ─── Customers ────────────────────────────────────────────────────────────────

export const getCustomers = () => (get('lusso_customers') || []).filter(c => !c.deletedAt);

export const restoreCustomer = async (id) => {
  // First restore locally if the record is still in localStorage
  const all = get('lusso_customers') || [];
  const idx = all.findIndex(c => c.id === id);
  if (idx >= 0) {
    all[idx] = { ...all[idx], deletedAt: null };
    set('lusso_customers', all);
  }

  // Clear deleted_at in Supabase (await so hydration gets the clean record)
  await db.restoreCustomer(id);

  // Re-hydrate customers from Supabase — this brings the record back even if
  // it was removed from localStorage by a previous hydration cycle
  await hydrateFromSupabase();

  window.dispatchEvent(new CustomEvent('lusso:data-changed'));
};

export const deleteCustomer = (id, deletedBy = 'Admin') => {
  const all = get('lusso_customers') || [];
  const idx = all.findIndex(c => c.id === id);
  if (idx < 0) return;
  const now = new Date().toISOString();
  all[idx] = { ...all[idx], deletedAt: now, deletedBy, updatedAt: now };
  set('lusso_customers', all);
  // Hard-delete from Supabase — fires Realtime DELETE event on all other devices instantly.
  // The local soft-delete above keeps the record hidden on this device until next reload.
  db.deleteCustomer(id);
};

export const bulkDeleteCustomers = (ids, deletedBy = 'Admin') => {
  ids.forEach(id => deleteCustomer(id, deletedBy));
};

export const getCustomer = (id) => (get('lusso_customers') || []).find(c => c.id === id);

/**
 * The phone identity the database matches on: last nine digits.
 *
 * Mirrors `phone_matching.sql` deliberately — an inbound SMS arrives as
 * "+61485075111" while the customer record says "0485 075 111", and the two
 * have to be the same person here for the same reason they already are there.
 */
export const phoneIdentityKey = (p) => String(p ?? '').replace(/\D/g, '').slice(-9);

/**
 * Look up a customer by strong identity — email or phone, never address.
 *
 * Read-only counterpart to `findOrCreateCustomer`'s matching rule, for callers
 * that want to know whether a profile exists without creating one. Requires a
 * full nine-digit phone so a truncated or junk number cannot match everybody.
 */
export const findCustomerByIdentity = ({ email, phone } = {}) => {
  const e = String(email ?? '').trim().toLowerCase();
  const p = phoneIdentityKey(phone);
  if (!e && p.length < 9) return null;
  return getCustomers().find(c =>
    (e && c.email && c.email.trim().toLowerCase() === e) ||
    (p.length === 9 && c.phone && phoneIdentityKey(c.phone) === p)
  ) || null;
};

export const findOrCreateCustomer = (data) => {
  const customers = getCustomers();
  // Match ONLY on strong identity (email or phone). Address alone is NOT an
  // identity — many people share an address (apartments, new owners), and
  // matching on it silently overwrote a different customer's name/phone/email.
  const existing = customers.find(c =>
    (data.email && c.email && c.email.toLowerCase() === data.email.toLowerCase()) ||
    (data.phone && c.phone && c.phone.replace(/\s/g, '') === data.phone.replace(/\s/g, ''))
  );
  if (existing) {
    // Same person → update, but NON-destructively: only apply new non-empty
    // values so a blank field in `data` never wipes existing details.
    const updated = { ...existing };
    for (const [k, v] of Object.entries(data)) {
      if (v !== '' && v !== null && v !== undefined) updated[k] = v;
    }
    updated.id = existing.id;
    updated.updatedAt = new Date().toISOString();
    saveCustomer(updated);
    return updated;
  }
  const customer = {
    id: uuidv4(),
    ...data,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };
  set('lusso_customers', [...customers, customer]);
  db.saveCustomer(customer);
  return customer;
};

export const saveCustomer = (customer) => {
  const customers = getCustomers();
  const idx = customers.findIndex(c => c.id === customer.id);
  const addressUpdates = customerQuoteAddressUpdates(
    get('lusso_quotes') || [], customers[idx], customer, new Date().toISOString(),getJobs(),
  );
  if (idx >= 0) {
    customers[idx] = { ...customer, updatedAt: new Date().toISOString() };
  } else {
    customers.push({ ...customer, createdAt: new Date().toISOString(), updatedAt: new Date().toISOString() });
  }
  set('lusso_customers', customers);
  db.saveCustomer(customers[customers.findIndex(c => c.id === customer.id)]);
  if (addressUpdates.length) {
    const byId = new Map(addressUpdates.map(quote => [quote.id, quote]));
    set('lusso_quotes', (get('lusso_quotes') || []).map(quote => byId.get(quote.id) || quote));
    // Use the existing write-ahead/outbox path, including retries when offline.
    // Do not run saveQuote: an address correction must not recost curtains,
    // change accepted selections or advance project status.
    for (const quote of addressUpdates) db.saveQuote(quote);
  }
};

// ─── Jobs ─────────────────────────────────────────────────────────────────────

export const getJobs = () => (get('lusso_jobs') || []).filter(j => !j.deletedAt);

/**
 * Hide a job and everything hanging off it. Nothing is destroyed.
 *
 * This used to soft-delete the job locally and hard-DELETE it from Supabase.
 * Because measure_sheets, installations, job_ai_messages and job_transcripts
 * all reference jobs ON DELETE CASCADE, that took the measure sheets with it —
 * the record of a site visit someone drove to, gone, with no way back and (the
 * audit trigger being a no-op at the time) no trace that it had ever existed.
 *
 * Everything is a soft delete now. Hydration filters on deleted_at, so the job
 * and its children disappear from the app exactly as before; the difference is
 * that the rows are still there when someone says "I didn't mean that".
 */
export const deleteJob = (id, deletedBy = 'Admin') => {
  const all = get('lusso_jobs') || [];
  const idx = all.findIndex(j => j.id === id);
  if (idx < 0) return;
  const now = new Date().toISOString();

  const markDeleted = (rec) => ({ ...rec, deletedAt: now, deletedBy, updatedAt: now });

  // Measure sheets → soft-delete both sides. They travel with the job so they
  // come back with it, rather than being cascaded into nothing.
  const allSheets = get('lusso_measure_sheets') || [];
  set('lusso_measure_sheets', allSheets.map(s => {
    if (s.jobId !== id || s.deletedAt) return s;
    const hidden = markDeleted(s);
    db.saveMeasureSheet(hidden);
    return hidden;
  }));

  // Install requests → same.
  const reqs = get('lusso_install_requests') || [];
  set('lusso_install_requests', reqs.map(r => {
    if (r.jobId !== id || r.deletedAt) return r;
    const hidden = markDeleted(r);
    db.saveInstallRequest(hidden);
    return hidden;
  }));

  // Quotes are deliberately left alone, still pointing at the job. They used to
  // be unlinked here to stay ahead of the FK's ON DELETE SET NULL — but with
  // nothing being hard-deleted that no longer fires, so nulling jobId locally
  // would only diverge from the server and be undone by the next hydration.
  // A hidden job keeps its quotes, and restoring it restores the thread.

  const hiddenJob = markDeleted(all[idx]);
  all[idx] = hiddenJob;
  set('lusso_jobs', all);
  db.saveJob(hiddenJob);   // carries deleted_at to the server; no row is removed
};

/** Bring back a job hidden by deleteJob(), along with its sheets and bookings. */
export const restoreJob = (id) => {
  const clear = (rec) => ({ ...rec, deletedAt: null, deletedBy: null, updatedAt: new Date().toISOString() });

  const all = get('lusso_jobs') || [];
  const idx = all.findIndex(j => j.id === id);
  if (idx < 0) return null;
  const job = clear(all[idx]);
  all[idx] = job;
  set('lusso_jobs', all);
  db.saveJob(job);

  const allSheets = get('lusso_measure_sheets') || [];
  set('lusso_measure_sheets', allSheets.map(s => {
    if (s.jobId !== id || !s.deletedAt) return s;
    const back = clear(s);
    db.saveMeasureSheet(back);
    return back;
  }));

  const reqs = get('lusso_install_requests') || [];
  set('lusso_install_requests', reqs.map(r => {
    if (r.jobId !== id || !r.deletedAt) return r;
    const back = clear(r);
    db.saveInstallRequest(back);
    return back;
  }));

  return job;
};

export const bulkDeleteJobs = (ids, deletedBy = 'Admin') => {
  ids.forEach(id => deleteJob(id, deletedBy));
};

export const getJob = (id) => (get('lusso_jobs') || []).find(j => j.id === id);

export const getJobsByCustomer = (customerId) => getJobs().filter(j => j.customerId === customerId);

// A job "needs attention" (stalled) when it's still open and hasn't been worked
// on in STALLED_DAYS. Only a real edit — which bumps updatedAt — clears it, so
// the flag stays put until you actually do something to the job. Robust to a
// missing/odd timestamp: unknown last-activity counts as stalled (better shown
// than silently dropped, which is what a slow/partial data load used to do).
export const STALLED_DAYS = 14;
export function isStalledJob(job) {
  if (!isJobOpen(job)) return false;
  const raw = job.updatedAt || job.createdAt;
  const t = raw ? new Date(raw).getTime() : NaN;
  const idleDays = Number.isNaN(t) ? Infinity : (Date.now() - t) / 86400000;
  return idleDays >= STALLED_DAYS;
}

export const nextJobNumber = () => {
  const n = (get('lusso_job_counter') || 0) + 1;
  set('lusso_job_counter', n);
  return `LUS-${String(n).padStart(4, '0')}`;
};

export const saveJob = (job) => {
  const jobs = getJobs();
  const idx = jobs.findIndex(j => j.id === job.id);
  const now = new Date().toISOString();
  const addresses=projectQuoteAddressUpdates(get('lusso_quotes') || [],jobs[idx],job,getCustomer(job.customerId),now);
  if (idx >= 0) {
    jobs[idx] = { ...job, updatedAt: now };
  } else {
    jobs.push({ ...job, createdAt: now, updatedAt: now });
  }
  set('lusso_jobs', jobs);
  db.saveJob(jobs[jobs.findIndex(j => j.id === job.id)]);
  if(addresses.length){const byId=new Map(addresses.map(q=>[q.id,q]));set('lusso_quotes',(get('lusso_quotes') || []).map(q=>byId.get(q.id) || q));for(const q of addresses)db.saveQuote(q);}
};

// Hide one or more jobs from the "needing installation scheduling" reminder
// without touching their status. Booking an install still clears them the
// normal way; this is for jobs that legitimately don't need a booking here.
//
// Dismissals live in their OWN table (scheduling_dismissals), NOT as a field on
// the job — so dismissing never rewrites/syncs the jobs list and can't churn or
// transiently truncate it. Worst case if this table fails to load is a job
// reappearing in the reminder (safe), never a job vanishing.
export const getSchedulingDismissals = () => get('lusso_scheduling_dismissals') || [];
export const getDismissedSchedulingIds = () => new Set(getSchedulingDismissals().map(d => d.id));

export const dismissJobScheduling = (jobIds) => {
  const ids = Array.isArray(jobIds) ? jobIds : [jobIds];
  const now = new Date().toISOString();
  const list = getSchedulingDismissals();
  const have = new Set(list.map(d => d.id));
  let changed = false;
  ids.forEach((jobId) => {
    if (!jobId || have.has(jobId)) return;
    const rec = { id: jobId, jobId, createdAt: now, updatedAt: now };
    list.push(rec);
    have.add(jobId);
    db.saveSchedulingDismissal(rec);
    changed = true;
  });
  if (changed) set('lusso_scheduling_dismissals', list);
};

// ── Quote follow-up dismissals ────────────────────────────────────────────────
// "Stop suggesting a follow-up for this quote."
//
// In its OWN table, not a flag on the quote, for the same reason scheduling
// dismissals are kept off jobs — and here there is a sharper reason too: a
// quote write carries the whole row, and quotes_guard_lifecycle rejects a
// writer whose view of the lifecycle is stale. Skipping a follow-up must never
// risk carrying an old status back over a live one.
export const getQuoteFollowUpDismissals = () => get('lusso_quote_followup_dismissals') || [];
export const getDismissedFollowUpIds = () => new Set(getQuoteFollowUpDismissals().map(d => d.quoteId || d.id));

export const dismissQuoteFollowUp = (quoteId) => {
  if (!quoteId) return;
  const list = getQuoteFollowUpDismissals();
  if (list.some(d => (d.quoteId || d.id) === quoteId)) return;
  const now = new Date().toISOString();
  const rec = { id: quoteId, quoteId, createdAt: now, updatedAt: now };
  list.push(rec);
  set('lusso_quote_followup_dismissals', list);
  db.saveQuoteFollowUpDismissal(rec);
};

export const restoreQuoteFollowUp = (quoteId) => {
  const list = getQuoteFollowUpDismissals();
  const next = list.filter(d => (d.quoteId || d.id) !== quoteId);
  if (next.length === list.length) return;
  set('lusso_quote_followup_dismissals', next);
  db.removeQuoteFollowUpDismissal(quoteId);
};

/**
 * Note that we chased this quote, without touching its lifecycle.
 *
 * Deliberately NOT sendQuote(): that sets status to 'Sent', which would undo
 * the knowledge that the customer had opened it ('Viewed'), and it is the
 * function that anchors the expiry. A follow-up is the same quote sent again —
 * the customer's deadline does not move and nothing about their decision has
 * changed.
 *
 * `lastFollowUpAt` is a real column so it syncs; the activity entry is local
 * only ('activity' is excluded from quote writes), which is why the timestamp
 * rather than the activity log is what the dashboard reads.
 */
export const recordQuoteFollowUp = (quoteId, user = 'System') => {
  const list = getQuotes();
  const idx  = list.findIndex(q => q.id === quoteId);
  if (idx < 0) return null;
  const now = new Date().toISOString();
  const entry = { id: uuidv4(), type: 'followed_up', note: 'Follow-up sent to customer', user, createdAt: now };
  list[idx] = {
    ...list[idx],
    lastFollowUpAt: now,
    updatedAt: now,
    activity: [entry, ...(list[idx].activity || [])],
  };
  set('lusso_quotes', list);
  db.saveQuote(list[idx]);
  return list[idx];
};

// Undo a dismissal — bring the job back into the scheduling reminder.
export const restoreJobScheduling = (jobId) => {
  const list = getSchedulingDismissals();
  const next = list.filter(d => d.id !== jobId);
  if (next.length === list.length) return;
  set('lusso_scheduling_dismissals', next);
  db.removeSchedulingDismissal(jobId);
};

export const createJob = (data) => {
  const id = uuidv4();
  const job = {
    id,
    customerId: data.customerId,
    jobNumber: nextJobNumber(),
    title: data.title || projectTitle(getCustomer(data.customerId), data.siteAddress),
    status: data.status || 'New Enquiry',
    assignedStaff: data.assignedStaff || '',
    urgency: data.urgency || 'Normal',
    measureDate: data.measureDate || null,
    quoteDueDate: data.quoteDueDate || null,
    installDate: data.installDate || null,
    siteAddress: data.siteAddress || '',
    accessInstructions: data.accessInstructions || '',
    parkingNotes: data.parkingNotes || '',
    siteConditionNotes: data.siteConditionNotes || '',
    internalNotes: data.internalNotes || '',
  };
  saveJob(job);
  addActivity({ jobId: id, type: 'job_created', message: 'Job created', user: data.createdBy || 'Admin' });
  return job;
};

export const createJobFromMeasureSheet = (measureSheet, customer) => {
  const job = {
    id: uuidv4(),
    customerId: customer.id,
    jobNumber: nextJobNumber(),
    title: projectTitle(customer, measureSheet.siteAddress),
    status: 'Measured',
    assignedStaff: measureSheet.measurer || '',
    measureDate: measureSheet.measureDate || null,
    quoteDueDate: null,
    installDate: null,
    urgency: measureSheet.urgency || 'Normal',
    accessInstructions: measureSheet.accessInstructions || '',
    parkingNotes: measureSheet.parkingNotes || '',
    siteConditionNotes: measureSheet.siteConditionNotes || '',
    internalNotes: measureSheet.internalNotes || '',
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };
  saveJob(job);
  addActivity({ jobId: job.id, type: 'job_created', message: 'Job created from measure sheet', user: measureSheet.measurer || 'System' });
  addActivity({ jobId: job.id, type: 'measure_created', message: 'Measure sheet submitted', user: measureSheet.measurer || 'System' });
  return job;
};

export const updateJobStatus = (jobId, newStatus, user = 'System') => {
  const jobs = getJobs();
  const idx = jobs.findIndex(j => j.id === jobId);
  if (idx < 0) return;
  const now = new Date().toISOString();
  // Stamp when the work was finished (once) so downstream (e.g. the review-ask
  // window) keys off completion, not an unrelated later edit's updatedAt.
  const completedAt = (['Completed', 'Installed'].includes(newStatus) && !jobs[idx].completedAt)
    ? now : jobs[idx].completedAt;
  jobs[idx] = { ...jobs[idx], status: newStatus, completedAt, updatedAt: now };
  set('lusso_jobs', jobs);
  db.saveJob(jobs[idx]);
  addActivity({ jobId, type: 'status_change', message: `Status changed to ${newStatus}`, user });
};

// Forward-only auto-advance: quote/measure/PO/install events nudge the linked
// job ahead so the job is always the single source of truth — they never move
// it backwards and never touch finished jobs. Manual overrides stay possible.
export const advanceJobStatus = (jobId, newStatus, user = 'System') => {
  if (!jobId) return;
  const job = getJob(jobId);
  if (!job) return;
  if (!canAdvanceProject(job.status, newStatus, JOB_STATUSES)) return;
  updateJobStatus(jobId, newStatus, user);
};

// ─── Measure Sheets ───────────────────────────────────────────────────────────

export const getMeasureSheets = () => (get('lusso_measure_sheets') || []).filter(ms => !ms.deletedAt);

// Prefix search: a term matches only when it starts a field, or starts a word
// within a field (fields are split on spaces and common separators like - / .).
// So searching "2690" matches a job number or phone segment that BEGINS with
// 2690, not one that merely contains it partway through. Multiple space-
// separated terms must all match (AND), each against some field/word.
export const searchMatch = (fields, rawSearch) => {
  const terms = String(rawSearch || '').toLowerCase().trim().split(/\s+/).filter(Boolean);
  if (!terms.length) return true;
  const tokens = [];
  for (const f of fields) {
    if (f == null || f === '') continue;
    const s = String(f).toLowerCase();
    tokens.push(s); // whole field (start-of-field match)
    for (const w of s.split(/[\s\-/,.()#]+/)) if (w) tokens.push(w); // word starts
  }
  return terms.every(t => tokens.some(tok => tok.startsWith(t)));
};

/**
 * The same idea for catalogue text, where a term may land mid-word.
 *
 * `searchMatch` above is deliberately prefix-only: on customers and jobs,
 * "2690" should find the job that STARTS 2690 and not every phone number with
 * those digits buried in it. Product names are the opposite — people look for
 * "screen" meaning "Sunscreen", and "pleat" meaning "Triple Pinch Pleat" — so
 * here a term matches anywhere.
 *
 * What the two share, and the thing that was actually missing, is that the
 * typed words do not have to appear together or in order. Every search box in
 * the app used to test the whole query as one contiguous string, so "triple
 * pleat" found nothing: the real name has "Pinch" sitting between those two
 * words. Terms are now matched one at a time, all of them required (AND, so
 * each extra word narrows the list) and each against every field at once.
 *
 * Fields are joined on a space, which is safe precisely because terms are
 * split on whitespace — no term can contain one, so none can match across the
 * join and pair the end of one field with the start of the next.
 */
export const searchMatchAnywhere = (fields, rawSearch) => {
  const terms = String(rawSearch || '').toLowerCase().trim().split(/\s+/).filter(Boolean);
  if (!terms.length) return true;
  const hay = fields.filter(f => f != null && f !== '').map(f => String(f).toLowerCase()).join(' ');
  return terms.every(t => hay.includes(t));
};

// ── Role-filtered getters ──────────────────────────────────────────────────────
export const getJobsFiltered          = (isAM, name) => getJobs().filter(j => isAM || j.assignedStaff === name);
export const getCustomersFiltered     = (isAM, name) => getCustomers().filter(c => isAM || !c.assignedTo || c.assignedTo === name);
export const getQuotesFiltered        = (isAM, name) => (getQuotes() || []).filter(q => !q.deletedAt && (isAM || q.salesperson === name));
export const getMeasureSheetsFiltered = (isAM, name) => getMeasureSheets().filter(ms => isAM || ms.measurer === name);

export const getMeasureSheet = (id) => (get('lusso_measure_sheets') || []).find(ms => ms.id === id && !ms.deletedAt);

export const getMeasureSheetByJob        = (jobId) => getMeasureSheets().find(ms => ms.jobId === jobId);
export const getMeasureSheetsByJob       = (jobId) => getMeasureSheets().filter(ms => ms.jobId === jobId);
export const getMeasureSheetsByCustomer  = (customerId) => getMeasureSheets().filter(ms => ms.customerId === customerId);

export const deleteMeasureSheet = (id, deletedBy = 'Admin') => {
  const all = get('lusso_measure_sheets') || [];
  const idx = all.findIndex(ms => ms.id === id);
  if (idx < 0) return;
  const now = new Date().toISOString();
  all[idx] = { ...all[idx], deletedAt: now, deletedBy, updatedAt: now };
  set('lusso_measure_sheets', all);
  // Unlink any quotes that pointed at this sheet, so they don't dangle.
  const quotes = get('lusso_quotes') || [];
  let unlinked = false;
  quotes.forEach(q => { if (q.measureSheetId === id) { q.measureSheetId = null; q.updatedAt = now; unlinked = true; db.saveQuote(q); } });
  if (unlinked) set('lusso_quotes', quotes);
  // Hard-delete from Supabase — fires Realtime DELETE event on all other devices instantly.
  db.deleteMeasureSheet(id);
};

export const bulkDeleteMeasureSheets = (ids, deletedBy = 'Admin') => {
  ids.forEach(id => deleteMeasureSheet(id, deletedBy));
};

/**
 * Would this write destroy measured work?
 *
 * True when the incoming sheet has meaningfully LESS in it than the copy already
 * stored — a house of line items collapsing to one blank row. That is never
 * something a person does by accident-free intent; it is what a lost tab, a
 * remounted page or a stale closure looks like from here.
 *
 * On 2026-09-07 exactly that wrote a blank sheet over a measured house, and
 * because hydration resolves by newest-wins, the blank version then became the
 * truth on every device. Deleting lines deliberately still works — it goes
 * through `allowShrink`, which only the explicit delete/clear paths set.
 */
const wouldDestroyContent = (incoming, stored) => {
  if (!stored) return false;
  const storedScore   = sheetContentScore(stored);
  const incomingScore = sheetContentScore(incoming);
  if (storedScore === 0) return false;                      // nothing to lose
  // Losing more than two thirds of the measured content, or dropping to a
  // single empty line, is treated as data loss rather than an edit.
  const collapsedToBlank = incomingScore === 0 && storedScore > 0;
  return collapsedToBlank || incomingScore < storedScore / 3;
};

/** Filled-in measurement fields across a sheet. Cheap proxy for "real work". */
export const sheetContentScore = (sheet) => {
  let n = 0;
  for (const li of sheet?.lineItems || []) {
    if (String(li.location || '').trim())     n++;
    if (String(li.widthMm  || '').trim())     n++;
    if (String(li.dropMm   || '').trim())     n++;
    if (String(li.fabricColour || '').trim()) n++;
    if (li.productTypeId || li.pricedItemId)  n++;
    if ((li.photoPaths || []).length)         n += 2;
  }
  return n;
};

/**
 * @param {object}  sheet
 * @param {object}  opts
 * @param {boolean} opts.allowShrink  the user really did delete lines — set ONLY
 *                                    by explicit delete/clear actions.
 */
/**
 * Save a measure sheet.
 *
 * `baseUpdatedAt` is the version the caller started from — the `updatedAt` it
 * loaded, or the one it got back from its own last save. Pass it and the write
 * becomes optimistic rather than blind: if the stored copy has moved on since
 * then, somebody else saved in between and this write would erase them.
 *
 * Without it a sheet is a whole-document last-writer-wins blob. Two tabs on one
 * sheet is not exotic — the measure sheet is open in one and the PO builder in
 * another — and the loser was silent. An editor sitting idle would republish
 * its stale copy over a fresh edit every thirty seconds, which is how a width
 * typed on site reverted on its own.
 *
 * A refused write returns the STORED copy, so the caller can show it and adopt
 * it, and fires `lusso:sheet-conflict` so it can say what happened. Nothing is
 * lost either way: the attempt is kept in version history, and `force` writes
 * through once the user has chosen.
 */
export const saveMeasureSheet = (sheet, { allowShrink = false, baseUpdatedAt = null, force = false } = {}) => {
  const sheets = getMeasureSheets();
  const idx = sheets.findIndex(s => s.id === sheet.id);
  const stored = idx >= 0 ? sheets[idx] : null;

  // Snapshot BOTH sides before anything is overwritten, so even a refused write
  // — and even the state that tried to cause it — is recoverable.
  if (stored) recordSheetVersion(stored, 'before-save');

  // ── Someone else got here first ──────────────────────────────────────────
  // Compare INSTANTS, not strings. The app writes `new Date().toISOString()`
  // ("…305Z") while a row that has been through Supabase comes back as
  // "…305+00:00" — the same moment, and `"…+00:00" > "…Z"` is false because
  // `+` sorts before `Z`. Compared as text this guard silently never fired,
  // which is the worst way for a safety check to fail.
  const baseMs   = baseUpdatedAt ? Date.parse(baseUpdatedAt) : NaN;
  const storedMs = stored?.updatedAt ? Date.parse(stored.updatedAt) : NaN;

  if (!force && Number.isFinite(baseMs) && Number.isFinite(storedMs) && storedMs > baseMs) {
    recordSheetVersion(sheet, 'conflict-refused');
    console.warn(
      `[data] measure sheet ${sheet.id}: stored copy moved on ` +
      `(${baseUpdatedAt} → ${stored.updatedAt}) — refusing to overwrite it.`,
    );
    try {
      window.dispatchEvent(new CustomEvent('lusso:sheet-conflict', {
        detail: { id: sheet.id, baseUpdatedAt, storedUpdatedAt: stored.updatedAt },
      }));
    } catch { /* non-browser */ }
    // Marked so the caller can tell a refusal from a save without comparing
    // timestamps itself — and get the same format trap a second time.
    return { ...stored, __conflict: true };
  }

  if (!allowShrink && wouldDestroyContent(sheet, stored)) {
    recordSheetVersion(sheet, 'refused-write');
    console.error(
      `[data] REFUSED to save measure sheet ${sheet.id}: it would drop content ` +
      `${sheetContentScore(stored)} → ${sheetContentScore(sheet)}. Kept the stored copy.`,
    );
    try {
      window.dispatchEvent(new CustomEvent('lusso:save-blocked', {
        detail: { id: sheet.id, storedScore: sheetContentScore(stored), incomingScore: sheetContentScore(sheet) },
      }));
    } catch { /* SSR */ }
    return stored;   // the caller gets the surviving copy, not the empty one
  }

  const now = new Date().toISOString();
  const record = { ...sheet, createdAt: sheet.createdAt || now, updatedAt: now };
  if (idx >= 0) sheets[idx] = record; else sheets.push(record);
  set('lusso_measure_sheets', sheets);
  recordSheetVersion(record, 'saved');
  db.saveMeasureSheet(record);
  if (hasRecordedMeasurements(record)) advanceJobStatus(sheet.jobId, 'Measured', sheet.measurer || 'System');
  return record;
};

// Clone a measure sheet into a fresh Draft — same customer, job link, specs and
// line items, but a new id, new line-item ids and today's measure date. The copy
// stays attached to the SAME job as the original (jobId/customerId carried over).
export const duplicateMeasureSheet = (id, overrides = {}) => {
  const original = getMeasureSheet(id);
  if (!original) return null;
  const now = new Date().toISOString();
  const dupe = {
    ...original,
    id: uuidv4(),
    status: 'Draft',
    // Keep the original's jobId/customerId (carried via the spread above) so the
    // copy shows up under the same job.
    measureDate: now.slice(0, 10),
    lineItems: (original.lineItems || []).map(li => ({ ...li, id: uuidv4() })),
    createdAt: now,
    updatedAt: now,
    deletedAt: null,
    deletedBy: null,
    // A copy is not an import and isn't tied to the original's quotes.
    importedFromExcel: undefined,
    originalFileName: undefined,
    importedAt: undefined,
    importNotes: undefined,
    importStatus: undefined,
    ...overrides,
  };
  saveMeasureSheet(dupe);
  return dupe;
};

// ─── Takeoffs (PDF plan markups) ────────────────────────────────────────────────
// One active takeoff per job. The PDF binary lives in Supabase Storage; the
// record here holds the file path, per-page scale, and the markup.
//
// The markup has two levels:
//   • `measurements` — the primitive: one line on one page, with a tag.
//   • `items`        — a window/opening: the label, qty, product type, status
//                      and the site photos, with its measurements pointing at
//                      it via `itemId`.
// Loose measurements (no itemId) still work exactly as they always did, so
// every takeoff recorded before items existed keeps flowing to the sheet.
export const getTakeoffs        = () => (get('lusso_takeoffs') || []).filter(t => !t.deletedAt);
export const getTakeoff         = (id) => (get('lusso_takeoffs') || []).find(t => t.id === id);
export const getTakeoffByJob    = (jobId) => getTakeoffs().find(t => t.jobId === jobId);

export const saveTakeoff = (takeoff) => {
  const all = get('lusso_takeoffs') || [];
  const idx = all.findIndex(t => t.id === takeoff.id);
  const now = new Date().toISOString();
  if (idx >= 0) {
    all[idx] = { ...takeoff, createdAt: takeoff.createdAt || now, updatedAt: now };
  } else {
    all.push({ ...takeoff, createdAt: takeoff.createdAt || now, updatedAt: now });
  }
  set('lusso_takeoffs', all);
  db.saveTakeoff(all[all.findIndex(t => t.id === takeoff.id)]);
};

export const deleteTakeoff = (id) => {
  const all = get('lusso_takeoffs') || [];
  const idx = all.findIndex(t => t.id === id);
  if (idx < 0) return;
  const now = new Date().toISOString();
  const rec = all[idx];
  all[idx] = { ...rec, deletedAt: now, updatedAt: now };
  set('lusso_takeoffs', all);
  db.deleteTakeoff(id);
  // Best-effort removal of every stored binary: the current plan, each earlier
  // revision, and any site photos. Non-fatal if it fails.
  const plans = [rec.filePath, ...(rec.revisions || []).map(r => r.filePath)].filter(Boolean);
  const photos = (rec.items || []).flatMap(i => (i.photos || []).map(p => p.path)).filter(Boolean);
  if (plans.length) removeTakeoffPlans(plans);
  if (photos.length) removeTakeoffPhotos(photos);
};

// Tags that map onto a measure-sheet dimension column.
// Drop and Height are the same physical dimension for window furnishings.
const TAKEOFF_TAG_COLUMN = { Width: 'widthMm', Drop: 'dropMm', Height: 'heightMm' };

/**
 * What a non-straight measurement has to tell the workroom.
 *
 * A bay or bow window measured as one straight line reads the CHORD, and a
 * track made to the chord is short. So the shape travels with the row: the
 * facet breakdown for a bay, and radius + arc for a curve — the two numbers a
 * supplier needs to bend track to.
 */
export const describeShape = (m) => {
  if (!m) return '';
  if (m.kind === 'chain' && m.segments?.length > 1) {
    return `Bay/splayed run — ${m.segments.map(v => Math.round(v)).join(' + ')} = ${Math.round(m.lengthMm)} mm total`;
  }
  if (m.kind === 'arc' && m.radiusMm) {
    return `Curved — radius ${Math.round(m.radiusMm)} mm, arc ${Math.round(m.lengthMm)} mm, chord ${Math.round(m.chordMm)} mm`;
  }
  return '';
};

/**
 * Flatten a takeoff into the rows it wants on the measure sheet.
 *
 * Two sources, in order:
 *   1. `items` — a window placed as one object. Carries everything the item
 *      knows (qty, product type, fixing) and owns a stable key, so renaming a
 *      window on the plan renames its sheet row instead of orphaning it.
 *   2. loose measurements — the original label-pairing behaviour, kept for
 *      takeoffs recorded before items existed. Grouped by shared label, and a
 *      value that would land on an already-filled column starts a new numbered
 *      group so two Widths never silently overwrite each other.
 *
 * Returns `[{ key, label, widthMm, dropMm, ... }]`, `key` matching a line
 * item's `takeoffGroup`.
 */
export const takeoffRows = (takeoff) => {
  if (!takeoff) return [];
  const measurements = takeoff.measurements || [];
  const rows = [];

  // 1. Items ────────────────────────────────────────────────────────────────
  for (const item of takeoff.items || []) {
    const mine = measurements.filter(m => m.itemId === item.id);
    // Last one placed wins — re-measuring a window should replace, not stack.
    const pickM = (...tags) => [...mine].reverse().find(m => tags.includes(m.tag) && m.lengthMm != null) || null;
    const widthM = pickM('Width');
    const dropM  = pickM('Drop');
    const dropMm = item.dropMm !== '' && item.dropMm != null
      ? Math.round(Number(item.dropMm))
      : (dropM ? Math.round(dropM.lengthMm) : '');
    const label = (item.label || '').trim() || 'Unlabelled window';
    const shape = describeShape(widthM);
    const notes = [item.notes, shape].filter(Boolean).join(' · ');
    const common = {
      itemId: item.id,
      sheetLineId: item.sheetLineId || null,
      sheetSortOrder:item.sheetSortOrder,
      widthBasis:item.widthBasis || '',
      heightMm:pickM('Height')?.lengthMm || '',
      quantity: Math.max(1, Number(item.quantity) || 1),
      productTypeId: item.productTypeId || '',
      productNameSnapshot: item.productNameSnapshot || '',
      fixing: item.fixing || '',
      control: item.control || '',
      pageNumber: item.pageNumber || mine[0]?.pageNumber || null,
      photoCount: (item.photos || []).length,
    };

    // A bay is usually THREE blinds, not one wide one. When the window says so,
    // each facet becomes its own row — that's what actually gets ordered.
    if (item.splitSegments !== false && widthM?.kind === 'chain' && widthM.segments?.length > 1) {
      widthM.segments.forEach((seg, i) => {
        if(item.excludedSegments?.includes(i))return;
        rows.push({
          ...common,
          sheetLineId:i===0?common.sheetLineId:null,
          inheritSheetLineId:common.sheetLineId,
          key: `item:${item.id}#${i}`,
          label: `${label} — ${i + 1} of ${widthM.segments.length}`,
          widthMm: Math.round(seg),
          dropMm,
          notes: [item.notes, `Facet ${i + 1} of a ${widthM.segments.length}-part bay (total ${Math.round(widthM.lengthMm)} mm)`]
            .filter(Boolean).join(' · '),
        });
      });
      continue;
    }

    rows.push({ ...common, key: `item:${item.id}`, label, widthMm: widthM ? Math.round(widthM.lengthMm) : '', dropMm, notes });
  }

  // 2. Loose measurements ───────────────────────────────────────────────────
  const groups = new Map();
  let unlabelled = 0;
  for (const m of measurements) {
    if (m.itemId) continue;
    const col = TAKEOFF_TAG_COLUMN[m.tag];
    if (!col || m.lengthMm == null) continue;
    const base = (m.label || '').trim() || `Unlabelled ${++unlabelled}`;
    let key = base, n = 1;
    while (groups.has(key) && groups.get(key)[col] !== '') { n += 1; key = `${base} (${n})`; }
    if (!groups.has(key)) groups.set(key, { widthMm: '', dropMm: '', heightMm:'', pageNumber: m.pageNumber, notes: '', measurementIds:[] });
    groups.get(key)[col] = Math.round(m.lengthMm);
    groups.get(key).measurementIds.push(m.id);
    if(m.sheetSortOrder!==undefined)groups.get(key).sheetSortOrder=m.sheetSortOrder;
    const shape = describeShape(m);
    if (shape) groups.get(key).notes = [groups.get(key).notes, shape].filter(Boolean).join(' · ');
  }
  for (const [label, vals] of groups) {
    rows.push({
      // Legacy key format (the bare label) so sheets written before items
      // existed keep matching their rows instead of being rebuilt.
      key: label,
      measurementIds: vals.measurementIds,
      sheetSortOrder:vals.sheetSortOrder,
      itemId: null,
      label,
      widthMm: vals.widthMm,
      dropMm: vals.dropMm,
      heightMm: vals.heightMm || '',
      quantity: 1,
      productTypeId: '',
      productNameSnapshot: '',
      fixing: '',
      control: '',
      notes: vals.notes || '',
      pageNumber: vals.pageNumber || null,
      photoCount: 0,
    });
  }
  return rows.sort((a,b)=>(a.sheetSortOrder??Infinity)-(b.sheetSortOrder??Infinity));
};

/**
 * Reconcile a takeoff into its job's measure sheet.
 *
 * Only rows flagged source:'takeoff' are ever touched, so manually-entered rows
 * are never clobbered. Two rules matter:
 *   • A field the takeoff doesn't know (blank product type, no fixing) never
 *     overwrites a value someone typed on the sheet.
 *   • Once a row has been CHECK-MEASURED on site, the plan no longer owns its
 *     dimensions — the scaled figures are kept alongside as `planWidthMm` /
 *     `planDropMm` purely so the variance can be shown.
 * Safe to call after every measurement add/edit/delete.
 */
export const applyTakeoffToMeasureSheet = (takeoff) => {
  if (!takeoff?.jobId) return;
  const rows=takeoffRows(takeoff);
  const sheets=getMeasureSheetsByJob(takeoff.jobId).filter(s=>!s.deletedAt);
  if(!sheets.length) { reconcileTakeoffSheet(takeoff,rows,null);return; }
  const owner=row=>sheets.find(s=>(s.lineItems || []).some(l=>(row.sheetLineId && l.id===row.sheetLineId) || (row.inheritSheetLineId && l.id===row.inheritSheetLineId) || (l.source==='takeoff' && l.takeoffGroup===row.key))) || sheets[0];
  for(const sheet of sheets) reconcileTakeoffSheet(takeoff,rows.filter(row=>owner(row).id===sheet.id),sheet);
};
function reconcileTakeoffSheet(takeoff,rows,suppliedSheet) {
  const byKey = new Map(rows.map(r => [r.key, r]));
  let sheet = suppliedSheet;
  const hadTakeoffRows = !!sheet?.lineItems?.some(li => li.source === 'takeoff');

  // Nothing to map and no prior takeoff rows to clean up → leave the sheet alone
  // (don't create an empty sheet just because a takeoff exists).
  if (rows.length === 0 && !hadTakeoffRows) return;

  if (!sheet) {
    const job = getJob(takeoff.jobId);
    const customerId = takeoff.customerId || job?.customerId || null;
    // Carry the customer's details onto the sheet, not just the id.
    //
    // A sheet generated from a takeoff used to arrive with customerId only, so
    // every list and document that renders the sheet's own customerName showed
    // "Unknown Customer" on a job that plainly had one — and the site address
    // and measure date were blank on the printed sheet.
    const customer = customerId ? getCustomer(customerId) : null;
    sheet = {
      id: uuidv4(),
      jobId: takeoff.jobId,
      customerId,
      customerName: customer?.name || job?.customerName || '',
      phone:        customer?.phone || '',
      email:        customer?.email || '',
      siteAddress:  job?.address || customer?.address || '',
      billingAddress: customer?.billingAddress || '',
      preferredContact: customer?.preferredContact || 'Any',
      status: 'Draft',
      measureDate: new Date().toISOString().slice(0, 10),
      measurer: job?.assignedStaff || '',
      lineItems: [],
    };
  }

  const items = [...(sheet.lineItems || [])];
  // Retain removed openings and their specifications for explicit scope review.
  const kept = items.map(li => li.source === 'takeoff' && !byKey.has(li.takeoffGroup)
    ? { ...li, takeoffRemoved: true } : { ...li });
  let order = kept.reduce((max, li) => Math.max(max, li.sortOrder ?? 0), -1);

  // Only fill a field the takeoff actually knows about.
  const fill = (target, field, value) => {
    if (value === '' || value === null || value === undefined) return;
    target[field] = value;
  };

  for (const row of rows) {
    const existing = kept.find(li => (row.sheetLineId && li.id === row.sheetLineId) || (li.source === 'takeoff' && li.takeoffGroup === row.key));
    if (existing) {
      const reviewed = planUpdate(existing, row, { fileName:takeoff.fileName, page:row.pageNumber, revision:takeoff.revision || 1 });
      const previousRevision=existing.planRevision || 1;
      const currentRevision=takeoff.revision || 1;
      if(previousRevision!==currentRevision) reviewed.planRevisionReview={from:previousRevision,to:currentRevision,fileName:takeoff.fileName,page:row.pageNumber};
      reviewed.planRevision=currentRevision;
      Object.assign(existing, reviewed, { source:'takeoff', takeoffGroup:row.key, planHeightMm:row.heightMm || existing.planHeightMm || '' });
      if(!existing.widthBasis && row.widthBasis) existing.widthBasis=row.widthBasis;
      // The sheet owns specifications. Plan fields can fill blanks, never replace an answer.
      for (const field of ['productTypeId','productNameSnapshot','fixing','control']) {
        if (!existing[field]) fill(existing, field, row[field]);
      }
    } else {
      const parent=row.inheritSheetLineId?items.find(l=>l.id===row.inheritSheetLineId):null;
      const inherited=parent?Object.fromEntries(OPENING_FIELDS.filter(f=>!['quantity','notes'].includes(f)).map(f=>[f,parent[f]])):{};
      kept.push({
        ...inherited,
        id: uuidv4(),
        location: row.label, lastPlanLabel:row.label,
        productTypeId: row.productTypeId, productNameSnapshot: row.productNameSnapshot,
        quantity: row.quantity, widthMm: row.widthMm, dropMm: row.dropMm,
        fabricColour: '', control: row.control, returnSide: '', motorSide: '', fixing: row.fixing,
        heading: '', attachedLining: false, liningFabricColour: '', hem: '',
        trackColour: '', baseBarColour: '', baseBarType: '', chainColour: '',
        notes: row.notes || 'From plan takeoff',
        ...inherited,
        source: 'takeoff', planRevision:takeoff.revision || 1, takeoffGroup: row.key,
        takeoffItemId: row.itemId, takeoffPage: row.pageNumber,
        // Scaled off a drawing until someone stands in the room and says
        // otherwise. `orderGate` below is what enforces that.
        measureSource: 'plan',
        planWidthMm: row.widthMm, planDropMm: row.dropMm, planHeightMm:row.heightMm || '', widthBasis:row.widthBasis || '',
        sortOrder: ++order,
      });
    }
  }

  // Never shrink the sheet merely because a plan or markup was replaced.
  saveMeasureSheet({ ...sheet, lineItems: kept }, { baseUpdatedAt:sheet.updatedAt });
};

/** Explicit reviewed edits, shared by takeoff and quote preparation. */
export const saveOpeningChanges = (jobId, changes, { baseUpdatedAt = null, by, source = 'Opening review', newLines = [], internalNote = '', sheetId = null, removedLineIds = [], lineOrder = null } = {}) => {
  const sheet = sheetId ? getMeasureSheet(sheetId) : getMeasureSheetByJob(jobId);
  if (sheet?.deletedAt) throw new Error('This measure sheet has been deleted.');
  if (sheet && sheet.jobId!==jobId) throw new Error('This sheet belongs to another project.');
  if (!sheet) throw new Error('Create a measure sheet before editing opening specifications.');
  if (baseUpdatedAt && Date.parse(sheet.updatedAt) > Date.parse(baseUpdatedAt)) return { ...sheet, __conflict:true };
  const lineItems = (sheet.lineItems || []).map(line => changes[line.id] ? editOpening(line, changes[line.id], {by,source}) : line);
  const known = new Set(lineItems.map(l => l.id));
  for (const line of newLines) if (!known.has(line.id)) { lineItems.push(line); known.add(line.id); }
  const arranged=arrangeOpenings(lineItems,{removedIds:removedLineIds,orderIds:lineOrder});
  const saved=saveMeasureSheet({ ...sheet, lineItems:arranged, internalNotes:[sheet.internalNotes,internalNote].filter(Boolean).join('\n\n') }, { baseUpdatedAt:baseUpdatedAt || sheet.updatedAt,allowShrink:removedLineIds.length>0 });
  if(saved?.__conflict || !saved)return saved;
  if(removedLineIds.length || lineOrder){
    const plan=getTakeoffByJob(jobId);
    if(plan){const removed=sheet.lineItems.filter(l=>removedLineIds.includes(l.id));const remaining=getMeasureSheetsByJob(jobId).flatMap(s=>s.lineItems || []);saveTakeoff(arrangePlan(plan,removed,remaining,arranged,takeoffRows(plan)));}
  }
  return saved;
};

// ─── Check measure ──────────────────────────────────────────────────────────
// A dimension scaled off a plan is an estimate: paper stretches, plans are
// superseded, and builders move openings. Ordering custom-made blinds against
// one is the most expensive mistake this business can make, so a takeoff row
// stays flagged `measureSource: 'plan'` until it has been confirmed on site.

/** Is this line still carrying plan-scaled dimensions? */
export const isPlanEstimate = (li) =>
  Boolean(isScopePlaceholder(li) || li?.planRevisionReview || li?.takeoffRemoved || Object.keys(li?.pendingPlanChanges || {}).length || ((li?.source === 'takeoff' || li?.measureSource === 'plan') && li?.measureSource !== 'site'));

/**
 * Difference between the plan figures and the confirmed site measure.
 * Returns null when the line was never plan-derived or isn't measured yet.
 */
export const lineVariance = (li) => {
  if (!li || li.measureSource !== 'site') return null;
  const pw = Number(li.planWidthMm) || 0;
  const pd = Number(li.planDropMm) || 0;
  const w  = Number(li.widthMm) || 0;
  const d  = Number(li.dropMm) || 0;
  if (!pw && !pd) return null;
  const widthDelta = pw && w ? w - pw : null;
  const dropDelta  = pd && d ? d - pd : null;
  const worst = Math.max(
    pw && w ? Math.abs(widthDelta) / pw : 0,
    pd && d ? Math.abs(dropDelta) / pd : 0
  );
  return {
    widthDelta, dropDelta,
    percent: worst * 100,
    // A plan that was out by more than 5% was worth check-measuring; worth
    // saying so, because it tells you how much to trust the rest of the sheet.
    significant: worst > 0.05,
  };
};

/**
 * Pure line transforms. The measure-sheet editor holds the sheet in local form
 * state until save, so it needs to patch a line WITHOUT writing to the store —
 * same logic, two callers.
 */
export const markLineCheckMeasured = (li, { widthMm, dropMm, by } = {}) => ({
  ...li,
  // Snapshot the plan figures the first time, so the variance survives the
  // site measure overwriting the live dimensions.
  planWidthMm: li.planWidthMm ?? li.widthMm,
  planDropMm:  li.planDropMm  ?? li.dropMm,
  widthMm: widthMm !== undefined && widthMm !== '' ? Number(widthMm) : li.widthMm,
  dropMm:  dropMm  !== undefined && dropMm  !== '' ? Number(dropMm)  : li.dropMm,
  measureSource: 'site',
  checkMeasuredAt: new Date().toISOString(),
  checkMeasuredBy: by || '',
});

export const markLinePlanEstimate = (li) => ({
  ...li,
  widthMm: li.planWidthMm ?? li.widthMm,
  dropMm:  li.planDropMm  ?? li.dropMm,
  measureSource: 'plan',
  checkMeasuredAt: null,
  checkMeasuredBy: '',
});

/**
 * Confirm a line's dimensions on site. Passing width/drop overrides the plan
 * figures; passing neither simply accepts the plan values as verified.
 */
export const confirmCheckMeasure = (sheetId, lineId, opts = {}) => {
  const sheet = getMeasureSheet(sheetId);
  if (!sheet) return null;
  const lineItems = (sheet.lineItems || []).map(li =>
    li.id === lineId ? markLineCheckMeasured(li, opts) : li);
  saveMeasureSheet({ ...sheet, lineItems });
  return getMeasureSheet(sheetId);
};

/** Undo a check measure (mis-tap, or the site measure turned out to be wrong). */
export const revertToPlanEstimate = (sheetId, lineId) => {
  const sheet = getMeasureSheet(sheetId);
  if (!sheet) return null;
  const lineItems = (sheet.lineItems || []).map(li =>
    li.id === lineId ? markLinePlanEstimate(li) : li);
  saveMeasureSheet({ ...sheet, lineItems });
  return getMeasureSheet(sheetId);
};

/** Confirm every outstanding plan-estimate line in one go. */
export const confirmAllCheckMeasures = (sheetId, by = '') => {
  const sheet = getMeasureSheet(sheetId);
  if (!sheet) return null;
  const lineItems = (sheet.lineItems || []).map(li =>
    isPlanEstimate(li) ? markLineCheckMeasured(li, { by }) : li);
  saveMeasureSheet({ ...sheet, lineItems });
  return getMeasureSheet(sheetId);
};

// ─── Install day ────────────────────────────────────────────────────────────
// A line is ticked off as it goes up. Stored on the line item itself (the
// measure sheet's `line_items` is jsonb, so this costs no migration) rather
// than a separate table, because the tick belongs to the same row the installer
// is reading the sizes off.

/** Has this line been installed? */
export const isInstalled = (li) => !!li?.installedAt;

/** Tick a line off, or untick it (a blind that came back down). */
export const setLineInstalled = (sheetId, lineId, installed, by = '') => {
  const sheet = getMeasureSheet(sheetId);
  if (!sheet) return null;
  const lineItems = (sheet.lineItems || []).map(li => li.id !== lineId ? li : (
    installed
      ? { ...li, installedAt: new Date().toISOString(), installedBy: by }
      : { ...li, installedAt: null, installedBy: '' }
  ));
  saveMeasureSheet({ ...sheet, lineItems });
  return getMeasureSheet(sheetId);
};

/** Tick off everything in one room at once. */
export const setRoomInstalled = (sheetId, lineIds, installed, by = '') => {
  const sheet = getMeasureSheet(sheetId);
  if (!sheet) return null;
  const ids = new Set(lineIds);
  const now = new Date().toISOString();
  const lineItems = (sheet.lineItems || []).map(li => !ids.has(li.id) ? li : (
    installed ? { ...li, installedAt: now, installedBy: by }
              : { ...li, installedAt: null, installedBy: '' }
  ));
  saveMeasureSheet({ ...sheet, lineItems });
  return getMeasureSheet(sheetId);
};

/** How far through the install this sheet is, counting quantities not rows. */
export const installProgress = (lineItems = []) => {
  let done = 0, total = 0;
  for (const li of lineItems) {
    const qty = Math.max(1, Number(li.quantity) || 1);
    total += qty;
    if (isInstalled(li)) done += qty;
  }
  return { done, total, remaining: total - done, complete: total > 0 && done === total };
};

/**
 * Ordering gate for a set of lines: which are still plan estimates.
 * `blocked` is what a purchase order should refuse to send.
 */
export const orderGate = (lineItems = [], sheet) => {
  const pending = lineItems.filter(line=>isPlanEstimate(line) || hasUncheckedPlanSize(line,sheet?.measurementSource));
  return {
    pending,
    blocked: pending.length > 0,
    count: pending.length,
    labels: pending.map(li => li.location || 'Unnamed'),
  };
};

// ─── Activity ─────────────────────────────────────────────────────────────────

export const getActivity = () => get('lusso_activity') || [];

export const getActivityByJob = (jobId) => getActivity().filter(a => a.jobId === jobId).sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));

export const addActivity = ({ jobId, type, message, user }) => {
  const now = new Date().toISOString();
  const entry = { id: uuidv4(), jobId, type, message, user, createdAt: now, updatedAt: now };
  const activity = getActivity();
  activity.unshift(entry);
  set('lusso_activity', activity);
  db.saveActivity(entry); // sync to Supabase (append-only)
};

// ─── PO message presets (email → pre-written message) ─────────────────────────
export const getPoPresets = () =>
  (get('lusso_po_message_presets') || []).filter(p => !p.deletedAt);

export const getPoPresetForEmail = (email) => {
  if (!email) return null;
  const e = email.trim().toLowerCase();
  return getPoPresets().find(p => (p.email || '').trim().toLowerCase() === e) || null;
};

// Upsert a preset (one per email). Returns the saved record.
export const savePoPreset = ({ id, email, message }) => {
  const presets = get('lusso_po_message_presets') || [];
  const now = new Date().toISOString();
  const trimmedEmail = (email || '').trim();
  let idx = id ? presets.findIndex(p => p.id === id) : -1;
  if (idx < 0) idx = presets.findIndex(p => !p.deletedAt && (p.email || '').trim().toLowerCase() === trimmedEmail.toLowerCase());
  let record;
  if (idx >= 0) {
    record = { ...presets[idx], email: trimmedEmail, message, deletedAt: null, updatedAt: now };
    presets[idx] = record;
  } else {
    record = { id: uuidv4(), email: trimmedEmail, message, createdAt: now, updatedAt: now };
    presets.push(record);
  }
  set('lusso_po_message_presets', presets);
  db.savePoMessagePreset(record);
  return record;
};

export const deletePoPreset = (id) => {
  const presets = get('lusso_po_message_presets') || [];
  const idx = presets.findIndex(p => p.id === id);
  if (idx < 0) return;
  presets[idx] = { ...presets[idx], deletedAt: new Date().toISOString() };
  set('lusso_po_message_presets', presets);
  db.deletePoMessagePreset(id);
};

// ─── Purchase order history ───────────────────────────────────────────────────
// Every PO that leaves the building is kept, with a frozen snapshot of the
// document that went out. The measure sheet behind it goes on changing; this
// doesn't — so "what was actually on the PO we sent" always has an answer, and
// a past order can be re-opened, edited and re-issued as a new revision.

const PO_KEY = 'lusso_purchase_orders';

export const getPurchaseOrders = () =>
  (get(PO_KEY) || [])
    .filter(po => !po.deletedAt)
    .sort((a, b) => new Date(b.createdAt || 0) - new Date(a.createdAt || 0));

export const getPurchaseOrder = (id) =>
  (get(PO_KEY) || []).find(po => po.id === id && !po.deletedAt) || null;

export const getPurchaseOrdersBySheet = (measureSheetId) =>
  getPurchaseOrders().filter(po => po.measureSheetId === measureSheetId);

export const getPurchaseOrdersByJob = (jobId) =>
  getPurchaseOrders().filter(po => po.jobId === jobId);

// PO numbers are sequential across the business (PO-0001, PO-0002…), so a
// supplier and the office are always talking about the same piece of paper.
const nextPoNumber = () => {
  const highest = (get(PO_KEY) || []).reduce((max, po) => {
    const n = parseInt(String(po.poNumber || '').replace(/[^0-9]/g, ''), 10);
    return Number.isFinite(n) && n > max ? n : max;
  }, 0);
  return `PO-${String(highest + 1).padStart(4, '0')}`;
};

/** The statuses that mean a document actually went out to a supplier. */
export const PO_ISSUED_STATUSES = ['sent', 'printed', 'downloaded', 'exported'];
const isIssuedStatus = (s) => PO_ISSUED_STATUSES.includes(s);

/**
 * Record (or update) a purchase order.
 *
 * Passing an `id` updates that order in place and bumps its revision — that's
 * a re-issue of the same PO after an edit. Without one, a new PO is created
 * and given the next number.
 *
 * `status: 'draft'` is the exception and deliberately touches very little. A
 * draft is work in progress, not a document a supplier is holding, so it:
 *   • writes `draftSnapshot` and leaves `snapshot` alone — `snapshot` is the
 *     record of what was actually issued, and overwriting it would destroy the
 *     only copy of what the supplier was really asked for
 *   • never bumps the revision — revisions count re-issues, not keystrokes
 *   • never downgrades an order that has already gone out
 * Issuing promotes the draft: `snapshot` is written and `draftSnapshot` cleared.
 */
export const savePurchaseOrder = ({ id, status, sentAt, ...fields }) => {
  const orders = get(PO_KEY) || [];
  const now = new Date().toISOString();
  const idx = id ? orders.findIndex(po => po.id === id) : -1;
  const saving = status === 'draft';

  let record;
  if (idx >= 0) {
    const prev = orders[idx];
    // The document only counts as re-issued when it actually changed. Printing
    // a copy of what was just sent is the same order, not revision 2. A draft
    // save is never a re-issue however much it changed.
    // Nor is the FIRST issue of a draft a revision: with no previous snapshot
    // there is nothing to have revised, and comparing against {} would hand
    // revision 2 to a document no supplier has ever seen.
    const changed = !saving && !!prev.snapshot &&
      JSON.stringify(prev.snapshot) !== JSON.stringify(fields.snapshot || {});
    // Archive what we're about to overwrite. The revision counter used to be
    // the only thing that survived a re-issue — the row was written back in
    // place and `snapshot` replaced, so "rev 3" described a document whose
    // earlier versions no longer existed anywhere. What the supplier was
    // originally asked for is the whole point of keeping revisions.
    const history = Array.isArray(prev.revisions) ? prev.revisions : [];
    record = {
      ...prev,
      ...fields,
      // A draft leaves the issued document untouched; issuing replaces it and
      // clears the draft it came from.
      snapshot:      saving ? (prev.snapshot ?? null) : (fields.snapshot ?? prev.snapshot ?? null),
      draftSnapshot: saving ? (fields.draftSnapshot ?? null) : null,
      revisions: changed
        ? [...history, {
            revision:     prev.revision || 1,
            snapshot:     prev.snapshot ?? null,
            itemCount:    prev.itemCount ?? null,
            recipient:    prev.recipient ?? null,
            subject:      prev.subject ?? null,
            message:      prev.message ?? null,
            dateRequired: prev.dateRequired ?? null,
            extraNotes:   prev.extraNotes ?? null,
            sentAt:       prev.sentAt ?? null,
            supersededAt: now,
          }]
        : history,
      // A confirmed send is the strongest thing that can happen to a PO — once
      // it has been sent, re-printing the same order doesn't undo that. Nor
      // does saving a draft take an order that has already gone out and call
      // it unissued again.
      status: prev.status === 'sent' ? 'sent'
            : (saving && isIssuedStatus(prev.status)) ? prev.status
            : (status || prev.status),
      sentAt: sentAt || prev.sentAt || null,
      revision: (prev.revision || 1) + (changed ? 1 : 0),
      deletedAt: null,
      updatedAt: now,
    };
    orders[idx] = record;
  } else {
    record = {
      id: uuidv4(),
      poNumber: nextPoNumber(),
      revision: 1,
      revisions: [],          // filled on the first re-issue, not before
      status: status || 'exported',
      sentAt: sentAt || null,
      ...fields,
      snapshot:      saving ? null : (fields.snapshot ?? null),
      draftSnapshot: saving ? (fields.draftSnapshot ?? null) : null,
      createdAt: now,
      updatedAt: now,
    };
    orders.unshift(record);
  }

  set(PO_KEY, orders);
  db.savePurchaseOrder(record);
  return record;
};

export const deletePurchaseOrder = (id) => {
  const orders = get(PO_KEY) || [];
  const idx = orders.findIndex(po => po.id === id);
  if (idx < 0) return;
  orders[idx] = { ...orders[idx], deletedAt: new Date().toISOString() };
  set(PO_KEY, orders);
  db.deletePurchaseOrder(id);
};

// ─── Suppliers (saved supplier list for purchase orders) ──────────────────────
export const getSuppliers = () =>
  (get('lusso_suppliers') || [])
    .filter(s => !s.deletedAt)
    .sort((a, b) => (a.name || '').localeCompare(b.name || ''));

// Upsert a supplier (one per name). Returns the saved record.
export const saveSupplier = ({ id, name, email }) => {
  const suppliers = get('lusso_suppliers') || [];
  const now = new Date().toISOString();
  const trimmedName = (name || '').trim();
  let idx = id ? suppliers.findIndex(s => s.id === id) : -1;
  if (idx < 0) idx = suppliers.findIndex(s => !s.deletedAt && (s.name || '').trim().toLowerCase() === trimmedName.toLowerCase());
  let record;
  if (idx >= 0) {
    record = { ...suppliers[idx], name: trimmedName, email: (email || '').trim(), deletedAt: null, updatedAt: now };
    suppliers[idx] = record;
  } else {
    record = { id: uuidv4(), name: trimmedName, email: (email || '').trim(), createdAt: now, updatedAt: now };
    suppliers.push(record);
  }
  set('lusso_suppliers', suppliers);
  db.saveSupplier(record);
  return record;
};

export const deleteSupplier = (id) => {
  const suppliers = get('lusso_suppliers') || [];
  const idx = suppliers.findIndex(s => s.id === id);
  if (idx < 0) return;
  suppliers[idx] = { ...suppliers[idx], deletedAt: new Date().toISOString() };
  set('lusso_suppliers', suppliers);
  db.deleteSupplier(id);
};

// ─── Staff ────────────────────────────────────────────────────────────────────

export const getStaff = () => get('lusso_staff') || [];

// ─── Calendar Events ──────────────────────────────────────────────────────────

export const getCalendarEvents = () =>
  (get('lusso_calendar_events') || []).filter(e => !e.isDeleted);

export const getCalendarEvent = (id) =>
  (get('lusso_calendar_events') || []).find(e => e.id === id);

export const getCalendarEventsByJob = (jobId) =>
  getCalendarEvents().filter(e => e.jobId === jobId).sort((a, b) => new Date(a.startAt) - new Date(b.startAt));

export const getCalendarEventsByCustomer = (customerId) =>
  getCalendarEvents().filter(e => e.customerId === customerId).sort((a, b) => new Date(a.startAt) - new Date(b.startAt));

export const saveCalendarEvent = (event, actorName = 'System') => {
  const all = get('lusso_calendar_events') || [];
  const idx = all.findIndex(e => e.id === event.id);
  const now = new Date().toISOString();
  let isNew = false;
  let record;
  if (idx >= 0) {
    record = { ...all[idx], ...event, updatedAt: now };
    all[idx] = record;
  } else {
    isNew = true;
    record = { ...event, createdAt: now, updatedAt: now };
    all.push(record);
  }
  set('lusso_calendar_events', all);
  const synced = db.saveCalendarEvent(record);
  if (record.jobId && !record.isDeleted && !['Cancelled','cancelled'].includes(record.status)) {
    if (record.eventType === 'measure') advanceJobStatus(record.jobId, ['Completed','completed'].includes(record.status) ? 'Measured' : 'Measure Booked', actorName);
    if (record.eventType === 'install' && ['Scheduled','scheduled','Confirmed','confirmed'].includes(record.status)) advanceJobStatus(record.jobId, 'Installation Booked', actorName);
    if (record.eventType === 'install' && ['Completed','completed'].includes(record.status)) {
      const unfinished = all.some(other => other.jobId === record.jobId && other.eventType === 'install' && !other.isDeleted && !['Completed','completed','Cancelled','cancelled'].includes(other.status));
      if (!unfinished) advanceJobStatus(record.jobId, 'Completed', actorName);
    }
  }

  // Write activity log when linked to a job
  if (event.jobId) {
    addActivity({
      jobId: event.jobId,
      type: isNew ? 'calendar_event_created' : 'calendar_event_updated',
      message: isNew
        ? `Calendar entry created: ${event.title || event.eventType}`
        : `Calendar entry updated: ${event.title || event.eventType}`,
      user: actorName,
    });
  }
  window.dispatchEvent(new CustomEvent('lusso:data-changed'));
  return synced;
};

export const deleteCalendarEvent = (id, deletedBy = 'System') => {
  const all = get('lusso_calendar_events') || [];
  const idx = all.findIndex(e => e.id === id);
  if (idx < 0) return;
  const now = new Date().toISOString();
  const record = { ...all[idx], isDeleted: true, deletedAt: now, deletedBy, updatedAt: now };
  all[idx] = record;
  set('lusso_calendar_events', all);
  // Hard-delete from Supabase — fires Realtime DELETE event on all other devices instantly.
  db.deleteCalendarEvent(id);
  window.dispatchEvent(new CustomEvent('lusso:data-changed'));
};

// ─── Constants ────────────────────────────────────────────────────────────────

export const JOB_STATUSES = [
  'New Enquiry',
  'Measure Booked',
  'Measured',
  'Quote Required',
  'Quoted',
  'Awaiting Approval',
  'Approved',
  'Ordered',
  'Received',
  'Installation Booked',
  'Installed',
  'Rework',
  'Completed',
  'Cancelled',
  'Lost',
];

/**
 * The three ways a job leaves the board, and why they are not one status.
 *
 * 'Completed' — delivered and done.
 * 'Cancelled' — it was going ahead and then wasn't: the customer pulled out,
 *               or we withdrew. Something was called off.
 * 'Lost'      — it never started: the quote expired, was declined, or simply
 *               went cold. Nothing was cancelled because nothing was agreed.
 *
 * Until now a quote that lapsed had to be filed as 'Cancelled', which reads as
 * a customer walking away from committed work and overstates how much of that
 * we do. It also meant the only alternative was leaving the job at 'Quoted'
 * forever, which is how ~28 dead projects came to sit in Stalled projects.
 *
 * Appended rather than inserted: `job_advance_status` in the database keys its
 * forward-only transitions off array position, and the dashboard's pipeline
 * chart indexes PIPELINE_RAMP by stage position.
 */
export const CLOSED_JOB_STATUSES = ['Completed', 'Cancelled', 'Lost'];

/** Exits, not stages — they have no place on the pipeline ladder. */
export const JOB_EXIT_STATUSES = ['Cancelled', 'Lost'];

/** Still live: on someone's plate, counts as pipeline, can go stale. */
export const isJobOpen = (job) => !!job && !CLOSED_JOB_STATUSES.includes(job.status);

export const STATUS_COLORS = {
  'New Enquiry':        'bg-slate-100 text-slate-700',
  'Measure Booked':     'bg-blue-100 text-blue-700',
  'Measured':           'bg-cyan-100 text-cyan-700',
  'Quote Required':     'bg-yellow-100 text-yellow-700',
  'Quoted':             'bg-orange-100 text-orange-700',
  'Awaiting Approval':  'bg-amber-100 text-amber-700',
  [QUOTE_VIEWED_PROJECT_STATUS]: 'bg-sky-100 text-sky-800',
  'Approved':           'bg-lime-100 text-lime-700',
  'Ordered':            'bg-purple-100 text-purple-700',
  'Received':           'bg-violet-100 text-violet-700',
  'Installation Booked':'bg-indigo-100 text-indigo-700',
  'Installed':          'bg-teal-100 text-teal-700',
  'Rework':             'bg-rose-100 text-rose-700',
  'Completed':          'bg-green-100 text-green-700',
  'Cancelled':          'bg-red-100 text-red-700',
  // Neutral grey, not red: losing a quote is an ordinary outcome, not a fault.
  'Lost':               'bg-slate-200 text-slate-600',
};

export const PRODUCT_TYPES = [
  'Curtain', 'Roller Blind', 'Dual Roller Blind', 'Roman Blind', 'Venetian Blind',
  'Shutter', 'Pleated Blind', 'External Blind', 'Internal Glidescreen',
  'Pelmet', 'Cellular Blind', 'Awning',
];

export const CONTROL_OPTIONS       = ['Left', 'Right', 'RHS', 'LHS', 'C/O', 'C/O-FR', 'FR'];
export const RETURN_OPTIONS        = ['Left', 'Right', 'L/R', 'N/A'];
export const MOTOR_SIDE_OPTIONS    = ['Left', 'Right', 'N/A'];
export const FIXING_OPTIONS        = ['Ceiling', 'Face', 'Reveal'];
export const HEADING_OPTIONS       = ['Reverse Roll', 'Standard Roll', 'Wave Fold', 'Reverse Pleat', 'Gathered', 'Knife Pleat', 'Double Pinch Pleat', 'Triple Pinch Pleat'];
export const HEM_OPTIONS           = ['Chain Weight', 'Standard', 'Double 7', 'N/A'];
export const TRACK_COLOUR_OPTIONS  = ['White', 'Black', 'Birch White', 'Other'];
export const BASE_BAR_COLOUR_OPTIONS = [
  'NEW Textured White', 'NEW Textured Black', 'Anodised Clear',
  'White', 'Black', 'SandStone', 'Barley', 'Bone', 'Dune', 'Bronze Pearl', 'Other',
];
export const OPERATION_TYPE_OPTIONS = [
  'Li-ion Motor 1.1',
  'Li-ion Motor 2.0',
  'Li-ion Motor 3.0',
  'E6 ARC 240 RTS',
  'M6 - 240 WT',
  'Cherubini 240v',
  'CRM01',
  'Bendable track',
  'Fineline',
  'KAW',
  'MKH',
  'Dual KAW',
  'Dual MKH',
  'MKH and KAW',
  'Oslo 84 (240v)',
  'Oslo 84 (Manual)',
  'Oslo 83 (Battery)',
  'Oslo 70 (Recess)',
  'No tracks',
  'RB09',
];
export const BASE_BAR_TYPE_OPTIONS = ['Oval', 'D30 Bump', 'Smart Rail Fabric Wrap – FULL', 'Smart Rail Fabric Wrap – HALF', 'Smart Rail', 'Other'];
export const CHAIN_COLOUR_OPTIONS  = ['Black', 'White', 'Grey', 'Stainless'];

// ─── Measure-sheet dropdown options (built-in defaults + user additions) ────────
// The defaults above stay in code. Users can add extra options in Settings; those
// are stored (and synced) in lusso_measure_sheet_options and merged in at read time.
export const MS_OPTION_FIELDS = [
  { key: 'control',       label: 'Control',            defaults: CONTROL_OPTIONS },
  { key: 'returnSide',    label: 'Return',             defaults: RETURN_OPTIONS },
  { key: 'motorSide',     label: 'Motor Side',         defaults: MOTOR_SIDE_OPTIONS },
  { key: 'fixing',        label: 'Fixing',             defaults: FIXING_OPTIONS },
  { key: 'heading',       label: 'Heading / Roll',     defaults: HEADING_OPTIONS },
  { key: 'hem',           label: 'Hem',                defaults: HEM_OPTIONS },
  { key: 'trackColour',   label: 'Track Colour',       defaults: TRACK_COLOUR_OPTIONS },
  { key: 'baseBarColour', label: 'Bottom Rail Colour', defaults: BASE_BAR_COLOUR_OPTIONS },
  { key: 'operationType', label: 'Operation Type',     defaults: OPERATION_TYPE_OPTIONS },
  { key: 'baseBarType',   label: 'Bottom Rail Type',   defaults: BASE_BAR_TYPE_OPTIONS },
  { key: 'chainColour',   label: 'Chain Colour',       defaults: CHAIN_COLOUR_OPTIONS },
];
const MS_DEFAULTS = Object.fromEntries(MS_OPTION_FIELDS.map(f => [f.key, f.defaults]));

export const getMsCustomOptions = () => get('lusso_measure_sheet_options') || [];

// Merged options for a dropdown field: built-in defaults first, then custom
// additions (case-insensitive de-dupe against defaults + each other).
//
// A product type may override a field's options entirely (e.g. a Roller Blind's
// Operation Types differ from a Curtain's) — stored on the type as
// `options[fieldKey]`. When an override is present it wins; otherwise fall back
// to the global default + custom list.
//
// Cached per field, keyed on the custom-options table's write version. A
// measure sheet in table view calls this once per dropdown per row per render —
// 100+ times per keystroke on a real sheet — and uncached each call decoded the
// whole custom-options table from localStorage. The cache also hands back the
// SAME array reference between writes, so a memoised row doesn't re-render just
// because its option list was rebuilt.
const MS_OPT_KEY = 'lusso_measure_sheet_options';
let _msOptCache = { v: -1, byField: new Map() };

/** Does a custom option apply to this product type? No scope = every type. */
const msOptionAppliesTo = (option, productType) => {
  const ids = option.productTypeIds;
  if (!Array.isArray(ids) || ids.length === 0) return true;
  // Nothing picked yet — show everything rather than an empty dropdown.
  if (!productType) return true;
  return ids.includes(productType.id);
};

/**
 * The options for one measure-sheet dropdown.
 *
 * A product type's `options` override REPLACES the built-in defaults — that is
 * the point of it: a roller blind should offer its motors, not curtain tracks.
 * It used to replace the custom options added in Settings too, and return
 * before they were ever looked at. Since Curtain and Roller Blind both override
 * operationType, adding a track in Settings did nothing at all on the two
 * products where track and motor options actually matter, while Settings said
 * "your additions apply to every measure sheet". That is the bug this fixes:
 * the override narrows the BUILT-INS, and anything added by hand is then
 * merged on top — on the types it was scoped to.
 */
export const getMsOptions = (fieldKey, productType = null) => {
  // The result now depends on the product type, so the cache has to key on it.
  // Keyed on fieldKey alone, one product's list was served to every other.
  const cacheKey = `${fieldKey}|${productType?.id || ''}`;
  const v = lsVersion(MS_OPT_KEY);
  if (_msOptCache.v !== v) _msOptCache = { v, byField: new Map() };
  const cached = _msOptCache.byField.get(cacheKey);
  if (cached) return cached;

  const override = productType && productType.options && productType.options[fieldKey];
  const base = Array.isArray(override) ? override : (MS_DEFAULTS[fieldKey] || []);

  const seen = new Set(base.map(v2 => String(v2).toLowerCase()));
  const custom = [];
  getMsCustomOptions()
    .filter(o => o.field === fieldKey && msOptionAppliesTo(o, productType))
    .forEach(o => {
      const k = String(o.value).toLowerCase();
      if (!seen.has(k)) { seen.add(k); custom.push(o.value); }
    });

  const merged = [...base, ...custom];
  _msOptCache.byField.set(cacheKey, merged);
  return merged;
};

/** True when a product type has an explicit option override for a field. */
export const hasTypeOptionOverride = (productType, fieldKey) =>
  Array.isArray(productType?.options?.[fieldKey]);

/**
 * `productTypeIds`: which products offer this option. Empty = all of them.
 * The duplicate check runs against the UNSCOPED list, because two rows with the
 * same text would be indistinguishable in the dropdown however they're scoped.
 */
export const addMsOption = (fieldKey, value, productTypeIds = []) => {
  const v = String(value || '').trim();
  if (!v || !MS_DEFAULTS[fieldKey]) return null;
  if (getMsCustomOptions().some(o => o.field === fieldKey && String(o.value).toLowerCase() === v.toLowerCase())) return null;
  if ((MS_DEFAULTS[fieldKey] || []).some(o => String(o).toLowerCase() === v.toLowerCase())) return null;
  const row = {
    id: uuidv4(), field: fieldKey, value: v,
    productTypeIds: Array.isArray(productTypeIds) ? productTypeIds : [],
    createdAt: new Date().toISOString(),
  };
  const all = get('lusso_measure_sheet_options') || [];
  all.push(row);
  set('lusso_measure_sheet_options', all);
  db.saveMeasureSheetOption(row);
  return row;
};

/** Re-scope an existing option. [] = every product type. */
export const setMsOptionScope = (id, productTypeIds) => {
  const all = get('lusso_measure_sheet_options') || [];
  const idx = all.findIndex(o => o.id === id);
  if (idx < 0) return null;
  const row = { ...all[idx], productTypeIds: Array.isArray(productTypeIds) ? productTypeIds : [] };
  all[idx] = row;
  set('lusso_measure_sheet_options', all);
  db.saveMeasureSheetOption(row);
  return row;
};

export const deleteMsOption = (id) => {
  const all = get('lusso_measure_sheet_options') || [];
  const next = all.filter(o => o.id !== id);
  if (next.length === all.length) return;
  set('lusso_measure_sheet_options', next);
  db.deleteMeasureSheetOption(id);
};

// ─── BUZ export: fabric range → BUZ inventory code map ──────────────────────────
// The BUZ roller-blind import needs an exact INVENTORY CODE per blind (e.g.
// "ROLLSERBOO1"), which Lusso can't derive from its free-text fabric field. The
// user maintains this fabric-range → code table in Settings. Stored in
// Synced to Supabase (`buz_fabric_codes`). These were localStorage-only, which
// meant the inventory codes someone entered in the office did not exist on the
// iPad — and an export from the wrong device produced a file with every
// INVENTORY CODE blank, which BUZ rejects with a deserialization error that
// names no fabric. It is shared reference data, not a per-device preference.
// Rows that already existed on a device before this table was synced are not in
// the outbox and would otherwise sit there forever, invisible to everyone else.
// Push them once per session; `upsert` is keyed by id so re-sending is harmless,
// and a failure just re-queues through the normal retry path.
let buzCodesPushed = false;
const pushLegacyBuzFabricCodes = () => {
  if (buzCodesPushed) return;
  buzCodesPushed = true;
  for (const row of get('lusso_buz_fabric_codes') || []) {
    if (row?.id) db.saveBuzFabricCode(row);
  }
};

export const getBuzFabricCodes = () => { pushLegacyBuzFabricCodes(); return get('lusso_buz_fabric_codes') || []; };

export const saveBuzFabricCode = ({ id, range, code }) => {
  const r = String(range || '').trim();
  const c = String(code || '').trim();
  if (!r || !c) return null;
  const now = new Date().toISOString();
  const all = get('lusso_buz_fabric_codes') || [];
  if (id) {
    const row = { ...(all.find(e => e.id === id) || {}), id, range: r, code: c, updatedAt: now };
    set('lusso_buz_fabric_codes', all.map(e => (e.id === id ? row : e)));
    db.saveBuzFabricCode(row);
    return row;
  }
  const row = { id: uuidv4(), range: r, code: c, createdAt: now, updatedAt: now };
  all.push(row);
  set('lusso_buz_fabric_codes', all);
  db.saveBuzFabricCode(row);
  return row;
};

export const deleteBuzFabricCode = (id) => {
  const all = get('lusso_buz_fabric_codes') || [];
  const next = all.filter(e => e.id !== id);
  if (next.length === all.length) return;
  set('lusso_buz_fabric_codes', next);
  db.deleteBuzFabricCode(id);
};

/**
 * Resolve a fabric colour/name to its BUZ inventory code. Matches a mapping
 * entry whose `range` equals or is contained in the fabric text
 * (case-insensitive); the longest matching range wins so a specific range beats
 * a broad one. Returns '' when nothing matches.
 */
export const lookupBuzInventoryCode = (fabricColour) => {
  const hay = String(fabricColour || '').toLowerCase().trim();
  if (!hay) return '';
  let best = null;
  for (const e of getBuzFabricCodes()) {
    const key = String(e.range || '').toLowerCase().trim();
    if (!key) continue;
    if (hay === key || hay.includes(key)) {
      if (!best || key.length > best.len) best = { code: e.code, len: key.length };
    }
  }
  return best ? best.code : '';
};

// ─── BUZ export: Lusso value → BUZ value translation overrides ───────────────────
// Some BUZ dropdown columns (CONTROLTYPE, ROLLDIR, BOTTOMTRIM) use different
// wording than Lusso's own options. buzExport.js ships sensible defaults; these
// let the user override/extend them per Lusso option in Settings. Stored as
// { field: { lussoValueLower: buzValue } }, keyed by lower-cased Lusso value so
// lookups are case-insensitive. localStorage only, like the fabric-code table.
// Stored as ROWS (`lusso_buz_value_map_rows`, synced to `buz_value_maps`) rather
// than the nested { field: { from: to } } object they used to live in — the sync
// layer moves arrays of records keyed by id, and a single nested blob would make
// two people editing different fields overwrite each other wholesale.
//
// The read API still hands back the nested shape, so buzExport.js and Settings
// are unchanged.
const BUZ_VALUE_ROWS = 'lusso_buz_value_map_rows';
const BUZ_VALUE_LEGACY = 'lusso_buz_value_maps';

// One-time lift of the old per-device object into rows. Runs before any read so
// nobody's existing mappings disappear the moment this ships; the legacy key is
// cleared afterwards so it can never run twice.
let buzRowsMigrated = false;
const migrateBuzValueMaps = () => {
  if (buzRowsMigrated) return;
  buzRowsMigrated = true;
  const legacy = get(BUZ_VALUE_LEGACY);
  if (!legacy || typeof legacy !== 'object') return;
  const existing = get(BUZ_VALUE_ROWS) || [];
  const have = new Set(existing.map(r => `${r.field}|${r.fromValue}`));
  const now = new Date().toISOString();
  const added = [];
  for (const [field, map] of Object.entries(legacy)) {
    if (!map || typeof map !== 'object') continue;
    for (const [fromValue, toValue] of Object.entries(map)) {
      if (!toValue || have.has(`${field}|${fromValue}`)) continue;
      const row = { id: uuidv4(), field, fromValue, toValue, createdAt: now, updatedAt: now };
      added.push(row);
      db.saveBuzValueMap(row);          // push the rescued rows up too
    }
  }
  if (added.length) set(BUZ_VALUE_ROWS, [...existing, ...added]);
  try { localStorage.removeItem(BUZ_VALUE_LEGACY); } catch { /* private mode */ }
};

const buzValueRows = () => { migrateBuzValueMaps(); return get(BUZ_VALUE_ROWS) || []; };

/** Every override, as { field: { lussoValueLower: buzValue } }. */
export const getBuzValueMaps = () => {
  const out = {};
  for (const r of buzValueRows()) {
    if (!r?.field || !r?.fromValue) continue;
    (out[r.field] ||= {})[r.fromValue] = r.toValue;
  }
  return out;
};

/** The override map for one field ({ lussoValueLower: buzValue }); {} if none. */
export const getBuzValueMap = (field) => {
  const out = {};
  for (const r of buzValueRows()) {
    if (r?.field === field && r?.fromValue) out[r.fromValue] = r.toValue;
  }
  return out;
};

/**
 * Set (or clear) one Lusso→BUZ override. An empty `toValue` removes the override
 * so the built-in default applies again.
 */
export const setBuzValueMapEntry = (field, fromValue, toValue) => {
  const from = String(fromValue || '').trim().toLowerCase();
  if (!field || !from) return;
  const rows = buzValueRows();
  const existing = rows.find(r => r.field === field && r.fromValue === from);
  const to = String(toValue || '').trim();
  const now = new Date().toISOString();

  if (!to) {
    if (!existing) return;
    set(BUZ_VALUE_ROWS, rows.filter(r => r.id !== existing.id));
    db.deleteBuzValueMap(existing.id);
    return;
  }
  const row = existing
    ? { ...existing, toValue: to, updatedAt: now }
    : { id: uuidv4(), field, fromValue: from, toValue: to, createdAt: now, updatedAt: now };
  set(BUZ_VALUE_ROWS, existing ? rows.map(r => (r.id === row.id ? row : r)) : [...rows, row]);
  db.saveBuzValueMap(row);
};

// ─── Per-product-type spec schema ───────────────────────────────────────────────
// Every window-furnishing product only needs SOME of the spec fields (a Roller
// Blind has no heading/lining; a Curtain has no bottom rail). Each product type
// carries a `specs` array of the spec keys it uses; when unset we fall back to a
// sensible default per type, and to "show everything" for an unknown/new type so
// a spec is never accidentally hidden.
//
// itemField = the property stored on the line item (note: Operation Type reads
// from `trackType` but pulls its dropdown from the `operationType` option list).
/**
 * Every spec a line item can carry — the registry of what exists, not the
 * order anything is shown in.
 *
 * Display order belongs to each product type (see DEFAULT_TYPE_SPECS and the
 * stored `specs` array, which Settings lets you drag into the order you want).
 * This list only decides which specs are offered, how each maps onto the line
 * item, and which option family fills its dropdown.
 *
 * The order here is still a reasonable fallback — it is what a product type
 * with no configuration at all falls back to — so it is kept sensible rather
 * than arbitrary. But nothing on a configured type reads it for sequence.
 */
export const MS_SPEC_FIELDS = [
  { key: 'fixing',        itemField: 'fixing',         optionKey: 'fixing',         label: 'Fixing' },
  { key: 'control',       itemField: 'control',        optionKey: 'control',        label: 'Control' },
  { key: 'operationType', itemField: 'trackType',      optionKey: 'operationType',  label: 'Operation Type' },
  { key: 'motorSide',     itemField: 'motorSide',      optionKey: 'motorSide',      label: 'Motor Side' },
  { key: 'returnSide',    itemField: 'returnSide',     optionKey: 'returnSide',     label: 'Return' },
  { key: 'heading',       itemField: 'heading',        optionKey: 'heading',        label: 'Heading' },
  { key: 'hem',           itemField: 'hem',            optionKey: 'hem',            label: 'Hem' },
  { key: 'baseBarType',   itemField: 'baseBarType',    optionKey: 'baseBarType',    label: 'Bottom Rail Type' },
  { key: 'baseBarColour', itemField: 'baseBarColour',  optionKey: 'baseBarColour',  label: 'Bottom Rail Colour' },
  { key: 'trackColour',   itemField: 'trackColour',    optionKey: 'trackColour',    label: 'Track Colour' },
  { key: 'chainColour',   itemField: 'chainColour',    optionKey: 'chainColour',    label: 'Chain Colour' },
  { key: 'lining',        itemField: 'attachedLining', optionKey: null,             label: 'Lining' },
];
export const MS_SPEC_KEYS = MS_SPEC_FIELDS.map(f => f.key);
const MS_SPEC_BY_KEY = Object.fromEntries(MS_SPEC_FIELDS.map(f => [f.key, f]));

// Sensible defaults, keyed by product-type slug. Used until a type is explicitly
// configured in Settings. Editable there — these are just the starting point.
//
// THE ORDER OF EACH ARRAY IS THE ORDER THE SPECS ARE SHOWN. Blinds read how it
// mounts → how it's operated → the hardware → the colours, with type before the
// colour it constrains. Curtains lead with heading, because that is the first
// thing decided about a curtain and the thing everything else hangs off.
const DEFAULT_TYPE_SPECS = {
  'curtain':              ['heading', 'control', 'operationType', 'trackColour', 'fixing', 'returnSide', 'motorSide', 'hem', 'lining'],
  'roller-blind':         ['fixing', 'control', 'operationType', 'motorSide', 'baseBarType', 'baseBarColour', 'chainColour'],
  'dual-roller-blind':    ['fixing', 'control', 'operationType', 'motorSide', 'baseBarType', 'baseBarColour', 'chainColour'],
  'roman-blind':          ['fixing', 'control', 'operationType', 'motorSide', 'hem', 'chainColour', 'lining'],
  'venetian-blind':       ['fixing', 'control', 'chainColour'],
  'shutter':              ['fixing', 'control'],
  'pleated-blind':        ['fixing', 'control', 'baseBarColour', 'chainColour'],
  'external-blind':       ['fixing', 'control', 'operationType', 'motorSide', 'baseBarColour'],
  'internal-glidescreen': ['fixing', 'control'],
  'pelmet':               ['fixing', 'heading'],
  'cellular-blind':       ['fixing', 'control', 'baseBarColour', 'chainColour'],
  'awning':               ['fixing', 'control', 'operationType', 'motorSide'],
};

const typeSlug = (pt) =>
  pt?.slug || String(pt?.name || '').toLowerCase().replace(/\s+/g, '-').replace(/[^a-z0-9-]/g, '');

/**
 * The spec keys a product type uses, IN THE ORDER IT WANTS THEM SHOWN.
 *
 * Both branches used to re-filter through MS_SPEC_KEYS, which silently threw
 * the configured order away and imposed one global sequence on every product.
 * A roller blind and a curtain do not want the same order — a curtain leads
 * with its heading, a blind leads with how it mounts — and there was no way to
 * express that. The stored array's order is now authoritative.
 *
 * Unknown keys are dropped rather than trusted: `specs` is stored data and a
 * key retired from MS_SPEC_FIELDS would otherwise render as a blank field.
 */
export const getTypeSpecKeys = (productType) => {
  if (!productType) return MS_SPEC_KEYS;                        // no type chosen → show everything
  if (Array.isArray(productType.specs)) {                       // explicit config wins, order and all
    return productType.specs.filter(k => MS_SPEC_BY_KEY[k]);
  }
  const def = DEFAULT_TYPE_SPECS[typeSlug(productType)];
  return def ? def.filter(k => MS_SPEC_BY_KEY[k]) : MS_SPEC_KEYS; // unknown type → show everything
};

/** True if a line item already holds a value for a given spec key. */
export const specHasValue = (item, key) => {
  if (!item) return false;
  if (key === 'lining') return !!item.attachedLining || !!String(item.liningFabricColour || '').trim();
  const f = MS_SPEC_BY_KEY[key];
  const v = f && item[f.itemField];
  return v !== undefined && v !== null && String(v).trim() !== '';
};

/**
 * The spec keys to actually render for a line item: its product type's specs
 * PLUS any spec that already holds a value. The second part guarantees that
 * changing the product type (or opening a legacy sheet) can never hide data the
 * user already entered — it stays visible and editable.
 */
export const getVisibleSpecKeys = (item, productType) => {
  const configured = getTypeSpecKeys(productType);
  const seen = new Set(configured);
  // Anything the type doesn't ask for but the item already holds a value for
  // goes after the configured specs, in MS_SPEC_FIELDS order. It is a rescued
  // stray, so it should not push a deliberately-ordered spec down the card.
  const strays = MS_SPEC_KEYS.filter(k => !seen.has(k) && specHasValue(item, k));
  return [...configured, ...strays];
};

// Shared product-selection wiring for the measure-sheet card AND table pickers,
// so both offer the same choices (price library + product types) and write the
// same fields — they can never drift apart.
export const makeProductSelectHandlers = (setLineItem, idx, productTypes) => ({
  onSelect: (pricedItem) => {
    if (!pricedItem) {
      setLineItem(idx, 'pricedItemId', null);
      setLineItem(idx, 'productNameSnapshot', '');
      setLineItem(idx, 'productTypeId', '');
      return;
    }
    // Resolve a product type so the specs still filter: match the item's
    // category first, then a type whose name appears in the item name (longest
    // wins, so "Dual Roller Blind" beats "Roller Blind"). Price-library items
    // are often categorised "Sales", so the name fallback matters.
    const cat = (pricedItem.category || '').toLowerCase();
    const name = (pricedItem.itemName || '').toLowerCase();
    const pt =
      productTypes.find(p => p.name.toLowerCase() === cat) ||
      productTypes
        .filter(p => name.includes(p.name.toLowerCase()))
        .sort((a, b) => b.name.length - a.name.length)[0];
    setLineItem(idx, 'pricedItemId', pricedItem.id);
    setLineItem(idx, 'productNameSnapshot', pricedItem.itemName);
    setLineItem(idx, 'productTypeId', pt?.id || '');
  },
  onSelectType: (pt) => {
    if (!pt) {
      setLineItem(idx, 'productTypeId', '');
      setLineItem(idx, 'productNameSnapshot', '');
      setLineItem(idx, 'pricedItemId', null);
      return;
    }
    setLineItem(idx, 'productTypeId', pt.id);
    setLineItem(idx, 'productNameSnapshot', pt.name);
    setLineItem(idx, 'pricedItemId', null);
  },
});

export const MOUNT_TYPES = ['Ceiling Fix', 'Face Fix', 'Recess Fit', 'Outside Mount', 'Inside Mount'];
export const CONTROL_SIDES = ['Left', 'Right', 'Centre', 'Motorised', 'N/A'];
export const URGENCY_LEVELS = ['Low', 'Normal', 'High', 'Urgent'];
// ─── Installers ───────────────────────────────────────────────────────────────

export const INSTALLER_SERVICES = [
  'Curtain installation', 'Roller blind installation', 'External blind service',
  'Shutter installation', 'Track installation', 'Warranty work',
  'Site inspection', 'Repairs', 'Remove existing tracks',
  'Install ceiling-mounted curtain tracks', 'Motorised system installation',
];

export const ARRIVAL_TIMES = [
  '7:00 AM', '7:30 AM', '8:00 AM', '8:30 AM', '9:00 AM', '9:30 AM',
  '10:00 AM', '10:30 AM', '11:00 AM', '11:30 AM', '12:00 PM', '12:30 PM',
  '1:00 PM', '1:30 PM', '2:00 PM', '2:30 PM', '3:00 PM', '3:30 PM',
  '4:00 PM', 'Flexible – TBC',
];

export const DURATION_OPTIONS = [
  '30 minutes', '1 hour', '1.5 hours', '2 hours', '2.5 hours', '3 hours',
  '3.5 hours', '4 hours', '5 hours', '6 hours', 'Full day', 'Multi-day – TBC',
];

export const PICKUP_TYPES = [
  'No pickup required',
  'Pickup from Lusso warehouse',
  'Pickup from one supplier',
  'Pickup from multiple suppliers',
  'Products already onsite',
  'Service-only job',
];

export const INSTALL_REQUEST_STATUSES = [
  'Draft', 'Sent', 'Accepted', 'Declined', 'Cancelled', 'Expired', 'Rescheduled', 'Completed',
];

export const INSTALL_REQUEST_STATUS_COLORS = {
  Draft:       'bg-slate-100 text-slate-600',
  Sent:        'bg-blue-100 text-blue-700',
  Accepted:    'bg-green-100 text-green-700',
  Declined:    'bg-red-100 text-red-700',
  Cancelled:   'bg-slate-100 text-slate-500',
  Expired:     'bg-orange-100 text-orange-700',
  Rescheduled: 'bg-amber-100 text-amber-700',
  Completed:   'bg-teal-100 text-teal-700',
};

export const getInstallers = () => (get('lusso_installers') || []).filter(i => !i.deletedAt);

export const deleteInstaller = (id, deletedBy = 'Admin') => {
  const all = get('lusso_installers') || [];
  const idx = all.findIndex(i => i.id === id);
  if (idx < 0) return;
  const now = new Date().toISOString();
  all[idx] = { ...all[idx], deletedAt: now, deletedBy, updatedAt: now };
  set('lusso_installers', all);
  // Hard-delete from Supabase — fires Realtime DELETE event on all other devices instantly.
  db.deleteInstaller(id);
};

export const bulkDeleteInstallers = (ids, deletedBy = 'Admin') => {
  ids.forEach(id => deleteInstaller(id, deletedBy));
};
export const getInstaller = (id) => (get('lusso_installers') || []).find(i => i.id === id);
export const getActiveInstallers = () => getInstallers().filter(i => i.isActive);

export const saveInstaller = (installer) => {
  const list = getInstallers();
  const idx = list.findIndex(i => i.id === installer.id);
  const now = new Date().toISOString();
  if (idx >= 0) {
    list[idx] = { ...installer, updatedAt: now };
  } else {
    list.push({ ...installer, id: installer.id || uuidv4(), createdAt: now, updatedAt: now });
  }
  set('lusso_installers', list);
  db.saveInstaller(list[list.findIndex(i => i.id === installer.id)]);
};

// ─── Installation Requests ────────────────────────────────────────────────────

export const getInstallRequests = () => (get('lusso_install_requests') || []).filter(r => !r.deletedAt);
export const getInstallRequest = (id) => getInstallRequests().find(r => r.id === id);
export const getInstallRequestsByJob = (jobId) => getInstallRequests().filter(r => r.jobId === jobId);
export const getInstallRequestsByInstaller = (installerId) => getInstallRequests().filter(r => r.installerId === installerId);

/**
 * Look up an install request from a response link.
 *
 * This reads the SERVER, not localStorage, and that is the entire fix: the
 * installer opening the link has never signed in, so their browser holds no
 * copy of anything. The old version searched local state and therefore
 * resolved only on a staff machine that already had the record — the link was
 * "Link Not Found" on the one device it exists for.
 *
 * The RPC is SECURITY DEFINER and returns only what the installer is owed
 * before they commit: area, date, work, pickup. The site address and the
 * customer's contact details are deliberately not in it — the page promises
 * those come after acceptance.
 */
export const getInstallRequestByToken = async (token) => {
  if (!token || !supabase) return null;
  const { data, error } = await supabase.rpc('get_install_request_by_token', { p_token: token });
  if (error) { console.error('[install] token lookup failed:', error.message); return null; }
  return data || null;
};

export const saveInstallRequest = (req) => {
  const list = getInstallRequests();
  const idx = list.findIndex(r => r.id === req.id);
  const now = new Date().toISOString();
  if (idx >= 0) {
    list[idx] = { ...req, updatedAt: now };
  } else {
    list.push({ ...req, createdAt: now, updatedAt: now });
  }
  set('lusso_install_requests', list);
  db.saveInstallRequest(req);
};

// Remove a SINGLE booking/install request (soft-delete + sync), leaving the job
// and everything else on it untouched. Used by the calendar's per-pill delete,
// which previously deleted the whole job by mistake.
export const deleteInstallRequest = (id, deletedBy = 'Admin') => {
  const all = get('lusso_install_requests') || [];
  const idx = all.findIndex(r => r.id === id);
  if (idx < 0) return;
  const now = new Date().toISOString();
  all[idx] = { ...all[idx], deletedAt: now, deletedBy, updatedAt: now };
  set('lusso_install_requests', all);
  db.saveInstallRequest(all[idx]); // sync the soft-delete (deleted_at) — not a job delete
};

// A response link stays valid for this long after the request is created.
export const INSTALL_TOKEN_TTL_DAYS = 21;

export const createInstallRequest = (data) => {
  const id = uuidv4();
  const now = new Date();
  const req = {
    id,
    ...data,
    status: 'Draft',
    // Unguessable, action-prefixed tokens — NOT derivable from the request id.
    secureAcceptToken: `acc-${uuidv4()}`,
    secureDeclineToken: `dec-${uuidv4()}`,
    tokenExpiresAt: new Date(now.getTime() + INSTALL_TOKEN_TTL_DAYS * 86400000).toISOString(),
    sentAt: null,
    respondedAt: null,
    responseComment: '',
    createdAt: now.toISOString(),
    updatedAt: now.toISOString(),
  };
  saveInstallRequest(req);
  addActivity({ jobId: data.jobId, type: 'install_request_created', message: 'Installation request created', user: data.createdBy || 'System' });
  return req;
};

export const sendInstallRequest = (reqId, user = 'System') => {
  const list = getInstallRequests();
  const idx = list.findIndex(r => r.id === reqId);
  if (idx < 0) return;
  const now = new Date().toISOString();
  list[idx] = { ...list[idx], status: 'Sent', sentAt: now, updatedAt: now };
  set('lusso_install_requests', list);
  db.saveInstallRequest(list[idx]); // was local-only — sync the Sent status/sentAt
  addActivity({ jobId: list[idx].jobId, type: 'install_request_sent', message: `Installation request sent to ${getInstaller(list[idx].installerId)?.name || 'installer'}`, user });
  return list[idx];
};

/**
 * Record an installer's answer to a response link.
 *
 * Every decision here is the server's, for the same reason the lookup moved:
 * this runs in a browser that has never signed in, so it holds no copy of the
 * request to check against and no permission to write to the table. The RPC
 * decides which action the token means, whether the link has expired, and
 * whether it has already been answered — none of which a caller can influence.
 *
 * Returns the same shapes the page already handles:
 *   null                    — token not recognised
 *   { expired: true }       — link past its deadline
 *   { status, ... }         — the recorded response
 */
export const respondToInstallRequest = async (token, _action, comment = '') => {
  if (!token || !supabase) return null;

  const { data, error } = await supabase.rpc('respond_to_install_request', {
    p_token: token,
    p_comment: comment || '',
  });
  if (error) { console.error('[install] response failed:', error.message); return null; }

  if (!data?.ok) {
    if (data?.error === 'expired') return { expired: true };
    return null;                                   // not_found
  }

  // Keep any staff browser that happens to hold this request in step, so the
  // scheduler's screen doesn't sit on a stale "Sent" until the next hydration.
  const list = getInstallRequests();
  const idx = list.findIndex(r => r.secureAcceptToken === token || r.secureDeclineToken === token);
  if (idx >= 0) {
    list[idx] = {
      ...list[idx],
      status: data.status,
      respondedAt: new Date().toISOString(),
      responseComment: comment || list[idx].responseComment,
    };
    set('lusso_install_requests', list);
  }

  // Both of the side effects that used to run here now happen server-side, in
  // the one place that can be trusted to run them exactly once:
  //   · the job advances (forward-only) inside respond_to_install_request();
  //   · the staff notification is raised by the installations_notify trigger,
  //     which also pushes it to phones (see push_notifications.sql).

  return { status: data.status, alreadyResponded: !!data.alreadyResponded, responseComment: comment };
};

// ─── Notifications ────────────────────────────────────────────────────────────

/**
 * Newest first — and the sort is load-bearing, not cosmetic.
 *
 * Hydration replaces this list with the server's rows in the order it fetched
 * them, which is `created_at` ASCENDING. The bell renders `.slice(0, 20)`, so
 * on any account with more than twenty notifications it was showing the twenty
 * OLDEST and silently cutting off everything recent — the bell looked frozen
 * months in the past while new rows piled up off the end of the array.
 *
 * Sorting here rather than at the call site because every reader wants the
 * same order, and the stored order depends on whether the list was last
 * written by a hydrate (ascending) or by addNotification (unshift, descending).
 */
export const getNotifications = () =>
  (get('lusso_notifications') || [])
    .slice()
    .sort((a, b) => new Date(b.createdAt || 0) - new Date(a.createdAt || 0));

export const getUnreadNotifications = () => getNotifications().filter(n => !n.isRead);

/**
 * Where a notification takes you when it's tapped — on the bell or on a push.
 *
 * `link` is what the DB writes and is always preferred. It used to be the only
 * thing consulted, and track_quote_event was the one notification source that
 * never set it, so a quote opening landed you on its job at best — and on the
 * rows with no job either, tapping it did nothing whatsoever.
 *
 * Everything below `link` is a floor, not a routing table: it exists so that no
 * notification is ever a dead tap, including old rows and any type added later
 * that forgets to set a link. Landing somewhere adjacent and useful beats
 * landing nowhere.
 */
export const notificationLink = (n) => {
  if (!n) return '/today';
  if (n.link) return n.link;
  const job = n.jobId ? `/jobs/${n.jobId}` : null;
  switch (n.type) {
    // The quote itself is the point; its job is the next best thing.
    case 'quote_first_opened':
    case 'quote_viewed':
    case 'quote_accepted':
    case 'quote_declined':   return job || '/quotes';
    case 'comm_inbound':
    case 'web_enquiry':      return '/inbox';
    case 'install_accepted':
    case 'install_declined':
    case 'needs_booking':    return job || '/calendar';
    case 'review_ready':     return job || '/reviews';
    case 'task_assigned':
    case 'task_due':
    case 'morning_brief':    return '/today';
    default:                 return job || '/today';
  }
};

export const addNotification = ({ jobId, installRequestId, type, title, message }) => {
  const list = getNotifications();
  list.unshift({
    id: uuidv4(),
    jobId,
    installRequestId,
    type,
    title,
    message,
    isRead: false,
    createdAt: new Date().toISOString(),
  });
  // Cap the local store so it can't grow unbounded (only the newest are ever shown).
  set('lusso_notifications', list.slice(0, 200));
  db.saveNotification(list[0]);
};

// Read state is pushed, not just stored. These used to write localStorage only,
// and because a notification row carries no updatedAt for the hydrate merge to
// compare, the server's is_read:false won every time — so "Mark all read"
// cleared the badge until the next sync put all of them back.
export const markNotificationRead = (id) => {
  const list = getNotifications();
  const idx = list.findIndex(n => n.id === id);
  if (idx < 0) return;
  list[idx] = { ...list[idx], isRead: true };
  set('lusso_notifications', list);
  db.saveNotification(list[idx]);
};

/**
 * Mark the lot read.
 *
 * The local list is updated immediately so the badge clears the moment you
 * press it, and the server is told in ONE statement rather than one write per
 * notification. The old version fired an upsert per row — 124 of them on a real
 * account — and enough never landed that the server stayed unread; the next
 * hydrate then put the badge straight back, so the button looked broken.
 *
 * Returns a promise resolving to { ok } so the caller can say so if the server
 * refused. Local state is kept read either way: the person has seen them, and
 * the sticky-read rule in hydrateFromSupabase stops a stale server row undoing
 * that.
 */
export const markAllNotificationsRead = async () => {
  const list = getNotifications();
  if (!list.some(n => !n.isRead)) return { ok: true, changed: 0 };
  const changed = list.filter(n => !n.isRead).length;
  set('lusso_notifications', list.map(n => (n.isRead ? n : { ...n, isRead: true })));
  const res = await db.markAllNotificationsRead();
  return { ...res, changed };
};

// ─── Product Types ────────────────────────────────────────────────────────────

// ─── Product reference documents ──────────────────────────────────────────────
// Supplier spec sheets, install guides, warranty and care docs. The record here
// is metadata + a storage path; the binary is in the `product-docs` bucket and
// the extracted text is in its own table (see src/lib/productDocs.js).
//
// A document attaches to a PRICED ITEM by preference — a supplier's actual
// product, e.g. Verosol's Duo Pleated Blind (P201.0) — because two brands of
// "Pleated Blind" have different maximum widths and different fixings. Attaching
// to a product TYPE is the fallback, so a line with no priced item still finds
// something rather than nothing.

const PRODUCT_DOCS_KEY = 'lusso_product_documents';

export const getProductDocuments = () =>
  (get(PRODUCT_DOCS_KEY) || []).filter(d => !d.deletedAt);

export const getProductDocument = (id) => getProductDocuments().find(d => d.id === id) || null;

/** Documents for one product, priced-item matches first. */
// ── Scope ────────────────────────────────────────────────────────────────────
// One spec sheet normally covers a family, not a row: Verosol's P201.0 sheet
// applies to all 28 "Verosol / Pleated Blind" items in the price library, one
// per fabric. So a document declares what it applies to:
//
//   'item'     → one priced item
//   'supplier' → every priced item from `supplier`, optionally narrowed to
//                `category`; a blank category means everything they supply
//   'type'     → a Lusso product type, for products not in the price library
//
// Scope is stored, never inferred — `supplier` is also plain metadata on item-
// and type-scoped documents, and inferring from it would silently widen them.
export const DOC_SCOPES = ['item', 'supplier', 'type'];

const eq = (a, b) => String(a || '').trim().toLowerCase() === String(b || '').trim().toLowerCase();

/** Does one document apply to one priced item? */
export const docAppliesToPricedItem = (doc, item) => {
  if (!doc || !item) return false;
  if (doc.scope === 'item')     return doc.pricedItemId === item.id;
  if (doc.scope === 'supplier') {
    if (!eq(doc.supplier, item.supplier)) return false;
    return !String(doc.category || '').trim() || eq(doc.category, item.category);
  }
  return false; // 'type' documents are resolved through the product type, below
};

/** The priced items a supplier-scoped document covers. Powers the "applies to
 *  N products" preview on the upload form — an abstraction you can't see the
 *  reach of is one nobody trusts. */
export const getPricedItemsInScope = ({ supplier, category }) => {
  const s = String(supplier || '').trim();
  if (!s) return [];
  const c = String(category || '').trim();
  return getPricedItems().filter(i =>
    i.isActive !== false && eq(i.supplier, s) && (!c || eq(i.category, c)));
};

/** Supplier → categories present in the price library, for the scope picker. */
export const getSupplierCategories = (supplier) => {
  const s = String(supplier || '').trim();
  if (!s) return [];
  const seen = new Map();
  for (const i of getPricedItems()) {
    if (!eq(i.supplier, s)) continue;
    const c = String(i.category || '').trim();
    if (c && !seen.has(c.toLowerCase())) seen.set(c.toLowerCase(), c);
  }
  return [...seen.values()].sort((a, b) => a.localeCompare(b));
};

/** Every document that applies to a given product, by whichever route. */
export const getProductDocumentsFor = ({ pricedItem = null, productTypeId = null } = {}) =>
  getProductDocuments().filter(d =>
    (pricedItem && docAppliesToPricedItem(d, pricedItem)) ||
    (productTypeId && d.scope === 'type' && d.productTypeId === productTypeId));

/**
 * Document count per priced item, for the Price Library badges.
 *
 * Supplier-scoped documents are indexed by supplier|category first so this stays
 * one pass over the items rather than items × documents.
 */
export const getProductDocumentCounts = () => {
  const docs = getProductDocuments();
  const byPricedItem  = {};
  const byProductType = {};
  const bySupplierKey = {};   // "supplier|category" and "supplier|" → count

  for (const d of docs) {
    if (d.scope === 'item' && d.pricedItemId) {
      byPricedItem[d.pricedItemId] = (byPricedItem[d.pricedItemId] || 0) + 1;
    } else if (d.scope === 'supplier' && d.supplier) {
      const k = `${String(d.supplier).trim().toLowerCase()}|${String(d.category || '').trim().toLowerCase()}`;
      bySupplierKey[k] = (bySupplierKey[k] || 0) + 1;
    } else if (d.scope === 'type' && d.productTypeId) {
      byProductType[d.productTypeId] = (byProductType[d.productTypeId] || 0) + 1;
    }
  }

  if (Object.keys(bySupplierKey).length) {
    for (const i of getPricedItems()) {
      const s = String(i.supplier || '').trim().toLowerCase();
      if (!s) continue;
      const n = (bySupplierKey[`${s}|${String(i.category || '').trim().toLowerCase()}`] || 0)
              + (bySupplierKey[`${s}|`] || 0);
      if (n) byPricedItem[i.id] = (byPricedItem[i.id] || 0) + n;
    }
  }
  return { byPricedItem, byProductType };
};

export const saveProductDocument = (doc) => {
  const all = get(PRODUCT_DOCS_KEY) || [];
  const now = new Date().toISOString();
  const idx = all.findIndex(d => d.id === doc.id);
  const record = idx >= 0
    ? { ...all[idx], ...doc, updatedAt: now }
    : { ...doc, id: doc.id || uuidv4(), createdAt: doc.createdAt || now, updatedAt: now };
  if (idx >= 0) all[idx] = record; else all.push(record);
  set(PRODUCT_DOCS_KEY, all);
  db.saveProductDocument(record);
  return record;
};

/** Soft delete — the blob and the record both survive, so it can be undone. */
export const deleteProductDocument = (id) => {
  const all = get(PRODUCT_DOCS_KEY) || [];
  const idx = all.findIndex(d => d.id === id);
  if (idx < 0) return;
  all[idx] = { ...all[idx], deletedAt: new Date().toISOString() };
  set(PRODUCT_DOCS_KEY, all);
  db.deleteProductDocument(id);
};

export const saveProductDocumentText = (id, content) => db.saveProductDocumentText(id, content);
export const searchProductDocumentText = (q) => db.searchProductDocumentText(q);

/**
 * A snapshot for checking measure-sheet lines against supplier limits.
 *
 * Built ONCE per page (it reads two whole tables out of localStorage) and then
 * queried per line per render. The measure sheet re-renders on every keystroke,
 * so nothing in the returned resolver is allowed to touch storage again — that
 * is exactly the cost that made this page unusable before.
 *
 * Returns null when no document states any limits, so the caller can skip the
 * whole feature rather than pay for it.
 */
export const buildLimitsResolver = () => {
  const docs = getProductDocuments().filter(d => d.limits);
  if (!docs.length) return null;

  // Which line-item fields any condition reads. The caller uses this to tell
  // when a line's result can be reused, so editing a Location doesn't recompute
  // (and re-render) every row's warnings.
  const specFields = [...new Set(
    docs.flatMap(d => (d.limits.checks || []).map(c => c.when?.spec).filter(Boolean)),
  )];

  const items = new Map(getPricedItems().map(i => [i.id, i]));
  const bySupplier = docs.filter(d => d.scope === 'supplier');
  const byItem = new Map();
  const byType = new Map();
  for (const d of docs) {
    if (d.scope === 'item' && d.pricedItemId) {
      byItem.set(d.pricedItemId, [...(byItem.get(d.pricedItemId) || []), d]);
    } else if (d.scope === 'type' && d.productTypeId) {
      byType.set(d.productTypeId, [...(byType.get(d.productTypeId) || []), d]);
    }
  }

  // line → the documents whose scope covers it.
  const docsFor = (line) => {
    if (!line) return [];
    const out = [];
    const item = line.pricedItemId ? items.get(line.pricedItemId) : null;
    if (item) {
      out.push(...(byItem.get(item.id) || []));
      for (const d of bySupplier) if (docAppliesToPricedItem(d, item)) out.push(d);
    }
    if (line.productTypeId) out.push(...(byType.get(line.productTypeId) || []));
    return out;
  };

  // Everything a line's result depends on, as one cheap string.
  const signature = (line) =>
    [line.widthMm, line.dropMm, line.pricedItemId, line.productTypeId,
      ...specFields.map(f => line[f])].join('\u0001');

  return { docsFor, signature };
};

/** Every supplier name we know of, for the upload form's supplier guess. */
export const getKnownSuppliers = () => {
  const seen = new Map(); // lower → original casing
  for (const i of getPricedItems()) {
    const s = String(i.supplier || '').trim();
    if (s && !seen.has(s.toLowerCase())) seen.set(s.toLowerCase(), s);
  }
  for (const d of getProductDocuments()) {
    const s = String(d.supplier || '').trim();
    if (s && !seen.has(s.toLowerCase())) seen.set(s.toLowerCase(), s);
  }
  return [...seen.values()].sort((a, b) => a.localeCompare(b));
};

export const getProductTypes = () => (get('lusso_product_types') || []).sort((a, b) => a.sortOrder - b.sortOrder);
export const getActiveProductTypes = () => getProductTypes().filter(p => p.isActive);

export const saveProductType = (pt) => {
  const list = getProductTypes();
  const idx = list.findIndex(p => p.id === pt.id);
  const now = new Date().toISOString();
  if (idx >= 0) {
    list[idx] = { ...pt, updatedAt: now };
  } else {
    list.push({ ...pt, id: pt.id || uuidv4(), createdAt: now, updatedAt: now });
  }
  set('lusso_product_types', list);
  db.saveProductType(list[list.findIndex(p => p.id === pt.id)]);
};

export const addProductType = (name) => {
  const list = getProductTypes();
  const maxOrder = list.reduce((m, p) => Math.max(m, p.sortOrder), 0);
  const slug = name.toLowerCase().replace(/\s+/g, '-').replace(/[^a-z0-9-]/g, '');
  const pt = {
    id: uuidv4(),
    name,
    slug,
    isActive: true,
    sortOrder: maxOrder + 1,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };
  set('lusso_product_types', [...list, pt]);
  db.saveProductType(pt);
  return pt;
};

export const reorderProductType = (id, direction) => {
  // direction: 'up' | 'down'
  const list = getProductTypes(); // already sorted by sortOrder
  const idx = list.findIndex(p => p.id === id);
  if (idx < 0) return;
  const swapIdx = direction === 'up' ? idx - 1 : idx + 1;
  if (swapIdx < 0 || swapIdx >= list.length) return;
  const now = new Date().toISOString();
  const tempOrder = list[idx].sortOrder;
  list[idx] = { ...list[idx], sortOrder: list[swapIdx].sortOrder, updatedAt: now };
  list[swapIdx] = { ...list[swapIdx], sortOrder: tempOrder, updatedAt: now };
  set('lusso_product_types', list);
  db.saveProductType(list[idx]);
  db.saveProductType(list[swapIdx]);
};

// ─── Quotes ───────────────────────────────────────────────────────────────────

export const QUOTE_STATUSES = ['Draft', 'Sent', 'Viewed', 'Waiting', 'Accepted', 'Declined', 'Expired', 'Completed'];

/**
 * A note on `statusChangedAt`, which every quote carries but nothing here sets.
 *
 * Saving a quote pushes the WHOLE row, so an ordinary edit (retitle a line, fix
 * a price) carries a `status` field too: whatever this browser last pulled. If
 * the customer accepted in the meantime, that stale 'Sent' would land on top of
 * the acceptance and quietly un-sell the job.
 *
 * `statusChangedAt` is the version marker that stops it. It is read from the
 * server and written straight back untouched, so it says which lifecycle this
 * browser was looking at. The guard trigger on public.quotes honours a status
 * change only from a writer whose marker still matches the stored one, and
 * stamps the new value itself. Deliberately NOT set here: a timestamp from the
 * browser's own clock would make a laptop running slow look permanently stale.
 * See supabase/migrations/quote_status_guard.sql.
 */

// Statuses where the customer's link actually serves the quote.
export const QUOTE_LIVE_STATUSES = ['Sent', 'Viewed', 'Waiting'];
export const isQuoteLive = (q) => QUOTE_LIVE_STATUSES.includes(q?.status);

// Overdue means a customer is sitting on a live quote whose deadline has passed.
// Testing the expiry date alone flags every draft that's been open a while —
// drafts are given an expiry the day they're created, before anyone has seen
// them — and a quote pulled back offline isn't out with anyone either.
export const isQuoteOverdue = (q) =>
  !!q?.expiryDate && isQuoteLive(q) && new Date(q.expiryDate) < new Date();

export const QUOTE_STATUS_COLORS = {
  Draft:     'bg-slate-100 text-slate-600',
  Sent:      'bg-blue-100 text-blue-700',
  Viewed:    'bg-cyan-100 text-cyan-700',
  Waiting:   'bg-amber-100 text-amber-700',
  Accepted:  'bg-green-100 text-green-700',
  Declined:  'bg-red-100 text-red-700',
  Expired:   'bg-orange-100 text-orange-700',
  Completed: 'bg-teal-100 text-teal-700',
};

export const QUOTE_ITEM_TYPES = ['Required', 'Optional', 'Multiple Choice', 'Part'];
export const DEPOSIT_TYPES    = ['None', 'Fixed Amount', 'Percentage'];

/**
 * New margin-based pricing model.
 * sell = (unitCostPrice + labourCost) / (1 - marginPercent / 100)
 * If manualSellPrice is set (non-empty), it overrides the calculated sell price.
 * Returns per-unit figures plus lineTotal (finalSell × quantity).
 */
/**
 * The margin a new quote line starts on.
 *
 * One constant rather than a literal repeated at each place a line can be
 * created — a new item, a part, a saved item, a priced-library item, a measure
 * sheet import — because those drifting apart is how a quote ends up with two
 * different house margins on it depending on where each line came from.
 */
export const DEFAULT_MARGIN_PERCENT = 42.5;

export const calcItemPricing = (unitCostPrice, labourCost, marginPercent, manualSellPrice, quantity = 1, pricePerSqm = null, areaSqm = 0) => {
  const cost      = Number(unitCostPrice) || 0;
  const labour    = Number(labourCost)    || 0;
  const margin    = Number(marginPercent) || 0;
  const totalCost = cost + labour;
  const marginSell = margin < 100 ? totalCost / (1 - margin / 100) : totalCost;
  // Size-based ($/m²) pricing: when a per-sqm rate and an area are present, the
  // automatic sell price is rate × area (a size-priced item must never fall
  // through to $0). A manual override still wins over both.
  const rate    = Number(pricePerSqm) || 0;
  const area    = Number(areaSqm)     || 0;
  const sqmSell = (rate > 0 && area > 0) ? rate * area : null;
  const calcSell  = sqmSell != null ? sqmSell : marginSell;
  const hasManual = manualSellPrice !== '' && manualSellPrice !== null && manualSellPrice !== undefined;
  const finalSell = hasManual ? Number(manualSellPrice) : calcSell;
  const grossProfit = finalSell - totalCost;
  const gpPercent   = finalSell > 0 ? (grossProfit / finalSell * 100) : 0;
  const lineTotal   = finalSell * (Number(quantity) || 1);
  return { totalCost, calcSell, finalSell, grossProfit, gpPercent, lineTotal };
};

/**
 * Price a whole line item, deriving the $/m² area from its width × drop.
 * Use this everywhere a line item is priced so per-sqm items are consistent
 * across the builder, quote view, public page, dashboard and totals.
 */
export const linePricing = (li = {}) => {
  const w = Number(li.widthMm) || 0;
  const d = Number(li.dropMm)  || 0;
  const areaSqm = (w > 0 && d > 0) ? (w * d / 1_000_000) : 0;
  const priced = calcItemPricing(li.unitCostPrice, li.labourCost, li.marginPercent, li.manualSellPrice, li.quantity, li.pricePerSqm, areaSqm);
  // Optional per-line discount (backward-compatible): a percentage or a fixed
  // dollar amount off the unit sell price. Absent ⇒ pricing is unchanged, so
  // legacy/imported quotes (which bake discounts into the price) are untouched.
  const discPct = Number(li.discountPercent) || 0;
  const discAmt = Number(li.discountAmount)  || 0;
  const perUnitDiscount = discPct > 0 ? priced.finalSell * (discPct / 100)
                        : discAmt > 0 ? Math.min(discAmt, priced.finalSell)
                        : 0;
  if (perUnitDiscount <= 0) {
    return { ...priced, preDiscountSell: priced.finalSell, discountPerUnit: 0, discountTotal: 0 };
  }
  const qty            = Number(li.quantity) || 1;
  const netSell        = priced.finalSell - perUnitDiscount;
  const netGrossProfit = netSell - priced.totalCost;
  return {
    ...priced,
    preDiscountSell: priced.finalSell,
    finalSell:       netSell,
    discountPerUnit: perUnitDiscount,
    discountTotal:   perUnitDiscount * qty,
    grossProfit:     netGrossProfit,
    gpPercent:       netSell > 0 ? (netGrossProfit / netSell * 100) : 0,
    lineTotal:       netSell * qty,
  };
};

export const computeQuoteTotals = (lineItems = [], depositType = 'None', depositValue = 0, gstRate = 10, includesGST = true, selectedIds = [], discountType = 'None', discountValue = 0, motorisationPresets = null, motorisationApproval = undefined) => {
  // Remotes and chargers are derived from whichever motors are live, not
  // stored, so they are resolved here rather than at each of the dozen call
  // sites that price a quote. Idempotent, so passing already-resolved items
  // (the customer page does) cannot double-count them.
  //
  // `motorisationPresets` is the quote's OWN snapshot of the accessory prices
  // (see saveQuote). Passed in rather than looked up because this function
  // runs on every render of several pages and once per row on the quotes
  // list, and getPricedItems() decompresses and parses 779 rows each call.
  //
  // `motorisationApproval` is the ask-first gate. Once a person has answered,
  // nothing is derived here: accepting puts the accessories on as real lines,
  // and declining means they are genuinely off this quote. Absent (every quote
  // saved before the gate) still derives, so totals already sent don't move.
  // Every caller that has the quote in hand passes it — a missing one would
  // show a total the saved grand_total disagrees with.
  const active = withMotorisationAccessories(lineItems, selectedIds, motorisationPresets, motorisationApproval).filter(li =>
    li.type === 'Required' ||
    li.type === 'Part' ||
    (li.type === 'Optional' && selectedIds.includes(li.id)) ||
    (li.type === 'Multiple Choice' && selectedIds.includes(li.id))
  );
  let grossSubtotal = 0;   // sell total ex-GST, before quote-level discount
  const taxableLines = []; // preserve line boundaries for imported tax rounding
  let cost     = 0;   // our cost (materials + labour) for items where it's known
  let costKnown = active.length > 0; // false if any active item has no cost basis (e.g. imported quotes)
  active.forEach(li => {
    let lineSell;
    // New pricing model (has unitCostPrice field) — we know the cost basis.
    if (li.unitCostPrice !== undefined) {
      const { lineTotal, totalCost } = linePricing(li); // lineTotal is net of any per-line discount
      lineSell = lineTotal;
      cost     += totalCost * (Number(li.quantity) || 1);
    } else {
      // Legacy / imported (old unitPrice + labourCost model) — no cost basis,
      // so margin can't be computed for this quote.
      lineSell = ((Number(li.unitPrice) || 0) + (Number(li.labourCost) || 0)) * (Number(li.quantity) || 1);
      costKnown = false;
    }
    grossSubtotal += lineSell;
    // GST applies per line: a line flagged GST Free (taxable === false) is
    // excluded from the taxable base. Missing flag ⇒ taxable (back-compat).
    if (li.taxable !== false) taxableLines.push(lineSell);
  });
  // Quote-level discount (backward-compatible: 'None' ⇒ no change). Applied to
  // the ex-GST subtotal; the taxable base is reduced proportionally so GST is
  // charged on the discounted amount.
  const quoteDiscount = discountType === 'Percentage'   ? grossSubtotal * ((Number(discountValue) || 0) / 100)
                      : discountType === 'Fixed Amount' ? Math.min(Number(discountValue) || 0, grossSubtotal)
                      : 0;
  const discountFactor = grossSubtotal > 0 ? (1 - quoteDiscount / grossSubtotal) : 1;
  const subtotal        = grossSubtotal - quoteDiscount;
  const gst      = includesGST ? quoteGst(taxableLines, gstRate, discountFactor, Array.isArray(lineItems) && lineItems.some(li => li.gstRounding === 'line')) : 0;
  const total    = subtotal + gst;
  const deposit  = depositType === 'Percentage' ? total * (depositValue / 100)
                 : depositType === 'Fixed Amount' ? Number(depositValue)
                 : 0;
  // Margin = gross profit ex-GST. null when the cost basis is unknown (imported).
  const margin        = costKnown ? subtotal - cost : null;
  const marginPercent = (costKnown && subtotal > 0) ? (margin / subtotal * 100) : null;
  return { subtotal, grossSubtotal, discount: quoteDiscount, gst, total, deposit, cost, margin, marginPercent, costKnown };
};

/** Accepted values are recomputed from saved choices, never a stale forecast. */
export const quoteValue = (quote) => {
  if (quote.status !== 'Accepted' && !quote.acceptedAt && quote.grandTotal != null) return quote.grandTotal;
  return computeQuoteTotals(
    quote.lineItems || [], quote.depositType, quote.depositValue,
    quote.gstRate, quote.includesGST, quoteSelectedIds(quote),
    quote.discountType, quote.discountValue, quote.motorisationPresets, quote.motorisationApproval
  ).total;
};

const SEED_QUOTES = [
  {
    id: 'qt-1',
    quoteNumber: 'QT-0001',
    version: 1,
    title: 'Brighton Residence – Full Window Treatment',
    status: 'Sent',
    customerId: 'cust-1',
    jobId: 'job-1',
    measureSheetId: 'ms-1',
    siteAddress: '14 Rosewood Drive, Brighton VIC 3186',
    introMessage: 'Thank you for the opportunity to quote on your window furnishings. Please find our detailed proposal below. We look forward to transforming your home.',
    termsAndConditions: 'A 50% deposit is required upon acceptance. Balance due on completion. Lead time is approximately 4–6 weeks from order. All products are custom-made and non-refundable.',
    internalNotes: 'Customer wants premium fabrics only. Check Acmeda stock for Wave Fold track.',
    salesperson: 'Alex Chen',
    expiryDate: '2025-05-17',
    followUpDate: '2025-05-10',
    depositType: 'Percentage',
    depositValue: 50,
    includesGST: true,
    gstRate: 10,
    showSizesToClient: false,
    sentAt: '2025-04-18T09:00:00.000Z',
    viewedAt: '2025-04-18T14:23:00.000Z',
    acceptedAt: null,
    declinedAt: null,
    acceptedBy: null,
    lineItems: [
      {
        id: 'qli-1', type: 'Required', choiceGroupId: null,
        location: 'Master Bedroom', productTypeId: 'pt-1', productNameSnapshot: 'Curtain',
        description: 'White Linen Sheer curtain with Wave Fold heading, ceiling fix',
        quantity: 1, widthMm: 3200, dropMm: 2450, fabricColour: 'White Linen Sheer',
        control: 'Left', returnSide: 'N/A', motorSide: 'N/A', fixing: 'Ceiling', heading: 'Wave Fold',
        trackBaseBarColour: 'Off White', baseBarType: '', chainColour: '',
        unitCostPrice: 650, labourCost: 180, marginPercent: 40, manualSellPrice: 1630, supplier: 'Acmeda', taxable: true,
        customerNotes: '200% fullness. Custom track length.', internalNotes: 'Order from Acmeda – check lead time', sortOrder: 0,
      },
      {
        id: 'qli-2', type: 'Required', choiceGroupId: null,
        location: 'Master Bedroom', productTypeId: 'pt-2', productNameSnapshot: 'Roller Blind',
        description: 'Midnight Grey blockout roller blind with D30 Bump base bar',
        quantity: 1, widthMm: 3200, dropMm: 2450, fabricColour: 'Midnight Grey',
        control: 'Right', returnSide: 'N/A', motorSide: 'N/A', fixing: 'Ceiling', heading: '',
        trackBaseBarColour: 'Black', baseBarType: 'D30 Bump', chainColour: 'Black',
        unitCostPrice: 380, labourCost: 120, marginPercent: 40, manualSellPrice: 1010, supplier: 'Luxaflex', taxable: true,
        customerNotes: 'Behind curtain rod.', internalNotes: '', sortOrder: 1,
      },
      {
        id: 'qli-3', type: 'Required', choiceGroupId: null,
        location: 'Living Room', productTypeId: 'pt-1', productNameSnapshot: 'Curtain',
        description: 'Natural Sheer curtain with Wave Fold heading, floor to ceiling',
        quantity: 1, widthMm: 4800, dropMm: 2700, fabricColour: 'Natural Sheer',
        control: 'Right', returnSide: 'N/A', motorSide: 'N/A', fixing: 'Ceiling', heading: 'Wave Fold',
        trackBaseBarColour: 'White', baseBarType: '', chainColour: '',
        unitCostPrice: 880, labourCost: 220, marginPercent: 40, manualSellPrice: 2200, supplier: 'Acmeda', taxable: true,
        customerNotes: 'Floor to ceiling. Double rod prepared for future blockout.', internalNotes: 'Quote double rod as optional upgrade', sortOrder: 2,
      },
      {
        id: 'qli-4', type: 'Optional', choiceGroupId: null,
        location: 'Living Room', productTypeId: 'pt-2', productNameSnapshot: 'Roller Blind',
        description: 'Future blockout roller blind upgrade – Living Room',
        quantity: 1, widthMm: 4800, dropMm: 2700, fabricColour: 'Arctic White Blockout',
        control: 'Right', returnSide: 'N/A', motorSide: 'N/A', fixing: 'Ceiling', heading: '',
        trackBaseBarColour: 'White', baseBarType: 'D30 Bump', chainColour: 'White',
        unitCostPrice: 480, labourCost: 150, marginPercent: 40, manualSellPrice: 1250, supplier: 'Luxaflex', taxable: true,
        customerNotes: 'Optional upgrade – add blockout blind behind sheer curtain.', internalNotes: '', sortOrder: 3,
      },
    ],
    activity: [
      { id: 'qa-1', type: 'created',  note: 'Quote created',                       user: 'Alex Chen',  createdAt: '2025-04-15T10:00:00.000Z' },
      { id: 'qa-2', type: 'sent',     note: 'Quote sent to customer via email',     user: 'Alex Chen',  createdAt: '2025-04-18T09:00:00.000Z' },
      { id: 'qa-3', type: 'viewed',   note: 'Customer opened the quote',            user: 'Customer',   createdAt: '2025-04-18T14:23:00.000Z' },
    ],
    comments: [
      { id: 'qc-1', type: 'customer', author: 'Sarah Mitchell', message: 'Could you also include a motorised option for the Living Room curtain?', createdAt: '2025-04-19T10:00:00.000Z' },
    ],
    createdAt: '2025-04-15T10:00:00.000Z',
    updatedAt: '2025-04-18T14:23:00.000Z',
  },
  {
    id: 'qt-2',
    quoteNumber: 'QT-0002',
    version: 1,
    title: 'South Yarra Apartment – Bedroom & Living',
    status: 'Accepted',
    customerId: 'cust-3',
    jobId: 'job-3',
    measureSheetId: 'ms-2',
    siteAddress: '3/42 Park Street, South Yarra VIC 3141',
    introMessage: 'Thank you for choosing Lusso Blinds & Curtains. Please see your personalised quote below.',
    termsAndConditions: 'A 50% deposit is required upon acceptance. Balance due on completion. Lead time is approximately 4–6 weeks from order.',
    internalNotes: '',
    salesperson: 'Alex Chen',
    expiryDate: '2025-05-06',
    followUpDate: null,
    depositType: 'Percentage',
    depositValue: 50,
    includesGST: true,
    gstRate: 10,
    showSizesToClient: false,
    sentAt: '2025-04-25T10:00:00.000Z',
    viewedAt: '2025-04-25T18:00:00.000Z',
    acceptedAt: '2025-04-27T11:00:00.000Z',
    declinedAt: null,
    acceptedBy: { name: 'Priya Sharma', email: 'priya.sharma@hotmail.com', acceptedAt: '2025-04-27T11:00:00.000Z' },
    lineItems: [
      {
        id: 'qli-5', type: 'Required', choiceGroupId: null,
        location: 'Bedroom', productTypeId: 'pt-2', productNameSnapshot: 'Roller Blind',
        description: 'Coastal White blockout roller blind, reveal fit',
        quantity: 2, widthMm: 1800, dropMm: 2100, fabricColour: 'Coastal White',
        control: 'Right', returnSide: 'N/A', motorSide: 'N/A', fixing: 'Reveal', heading: '',
        trackBaseBarColour: 'White', baseBarType: 'D30 Bump', chainColour: 'White',
        unitCostPrice: 220, labourCost: 100, marginPercent: 40, manualSellPrice: 620, supplier: 'Luxaflex', taxable: true,
        customerNotes: '', internalNotes: '', sortOrder: 0,
      },
      {
        id: 'qli-6', type: 'Required', choiceGroupId: null,
        location: 'Living Room', productTypeId: 'pt-1', productNameSnapshot: 'Curtain',
        description: 'Silver Sheer curtain with Wave Fold heading, motorised',
        quantity: 1, widthMm: 3600, dropMm: 2600, fabricColour: 'Silver Sheer',
        control: 'Left', returnSide: 'Left', motorSide: 'Left', fixing: 'Ceiling', heading: 'Wave Fold',
        trackBaseBarColour: 'Anodised', baseBarType: '', chainColour: '',
        unitCostPrice: 950, labourCost: 250, marginPercent: 40, manualSellPrice: 2450, supplier: 'Acmeda', taxable: true,
        customerNotes: 'Motorised operation.', internalNotes: 'Check wall bracket strength before install', sortOrder: 1,
      },
    ],
    activity: [
      { id: 'qa-4', type: 'created',  note: 'Quote created',                   user: 'Alex Chen',    createdAt: '2025-04-24T09:00:00.000Z' },
      { id: 'qa-5', type: 'sent',     note: 'Quote sent to customer via email', user: 'Alex Chen',    createdAt: '2025-04-25T10:00:00.000Z' },
      { id: 'qa-6', type: 'viewed',   note: 'Customer opened the quote',        user: 'Customer',     createdAt: '2025-04-25T18:00:00.000Z' },
      { id: 'qa-7', type: 'accepted', note: 'Customer accepted the quote',      user: 'Priya Sharma', createdAt: '2025-04-27T11:00:00.000Z' },
    ],
    comments: [],
    createdAt: '2025-04-24T09:00:00.000Z',
    updatedAt: '2025-04-27T11:00:00.000Z',
  },
  {
    id: 'qt-3',
    quoteNumber: 'QT-0003',
    version: 1,
    title: 'Mosman New Build – Roller Blinds',
    status: 'Draft',
    customerId: 'cust-2',
    jobId: 'job-2',
    measureSheetId: null,
    siteAddress: '7 Harbour View Crescent, Mosman NSW 2088',
    introMessage: 'Thank you for the opportunity to quote on your new build window furnishings. Please find our proposal below.',
    termsAndConditions: 'A 50% deposit is required upon acceptance. Balance due on completion.',
    internalNotes: 'Builder wants all blinds installed before handover June 1. Confirm stock levels.',
    salesperson: 'Jordan Lee',
    expiryDate: '2025-05-22',
    followUpDate: null,
    depositType: 'Percentage',
    depositValue: 50,
    includesGST: true,
    gstRate: 10,
    showSizesToClient: false,
    sentAt: null,
    viewedAt: null,
    acceptedAt: null,
    declinedAt: null,
    acceptedBy: null,
    lineItems: [
      {
        id: 'qli-7', type: 'Required', choiceGroupId: null,
        location: 'Master Bedroom', productTypeId: 'pt-2', productNameSnapshot: 'Roller Blind',
        description: 'Charcoal blockout roller blind, ceiling fix',
        quantity: 2, widthMm: 2100, dropMm: 2400, fabricColour: 'Charcoal Blockout',
        control: 'Right', returnSide: 'N/A', motorSide: 'N/A', fixing: 'Ceiling', heading: '',
        trackBaseBarColour: 'White', baseBarType: 'D30 Bump', chainColour: 'White',
        unitCostPrice: 290, labourCost: 120, marginPercent: 40, manualSellPrice: 800, supplier: 'Luxaflex', taxable: true,
        customerNotes: '', internalNotes: '', sortOrder: 0,
      },
      {
        id: 'qli-8', type: 'Optional', choiceGroupId: null,
        location: 'Master Bedroom', productTypeId: 'pt-3', productNameSnapshot: 'Dual Roller Blind',
        description: 'Upgrade to dual roller blind (sheer + blockout) – Master Bedroom',
        quantity: 2, widthMm: 2100, dropMm: 2400, fabricColour: 'Charcoal / Natural Sheer',
        control: 'Right', returnSide: 'N/A', motorSide: 'N/A', fixing: 'Ceiling', heading: '',
        trackBaseBarColour: 'White', baseBarType: '', chainColour: 'White',
        unitCostPrice: 440, labourCost: 150, marginPercent: 40, manualSellPrice: 1130, supplier: 'Luxaflex', taxable: true,
        customerNotes: 'Optional upgrade – dual roller for day/night control.', internalNotes: '', sortOrder: 1,
      },
    ],
    activity: [
      { id: 'qa-8', type: 'created', note: 'Quote created', user: 'Jordan Lee', createdAt: '2025-05-01T09:00:00.000Z' },
    ],
    comments: [],
    createdAt: '2025-05-01T09:00:00.000Z',
    updatedAt: '2025-05-01T09:00:00.000Z',
  },
];

const SEED_SAVED_ITEMS = [
  { id: 'si-1', name: 'Roller Blind Supply & Install',   productTypeId: 'pt-2',  productNameSnapshot: 'Roller Blind', description: 'Custom roller blind, supply and install',             unitCostPrice: '',  labourCost: 120, marginPercent: 40, manualSellPrice: '', taxable: true, notes: '' },
  { id: 'si-2', name: 'Curtain Track Supply & Install',  productTypeId: 'pt-1',  productNameSnapshot: 'Curtain',      description: 'Custom curtain with track, supply and install',       unitCostPrice: '',  labourCost: 180, marginPercent: 40, manualSellPrice: '', taxable: true, notes: '' },
  { id: 'si-3', name: 'Motor Upgrade – Somfy',           productTypeId: null,    productNameSnapshot: '',             description: 'Somfy motor upgrade for automated operation',         unitCostPrice: 300, labourCost: 80,  marginPercent: 40, manualSellPrice: 530, taxable: true, notes: 'Includes remote control' },
  { id: 'si-4', name: 'Check Measure Fee',               productTypeId: null,    productNameSnapshot: '',             description: 'On-site check measure visit',                        unitCostPrice: 0,   labourCost: 0,   marginPercent: 40, manualSellPrice: 88,  taxable: true, notes: 'Credited towards order value' },
  { id: 'si-5', name: 'Installation Labour (per hour)',  productTypeId: null,    productNameSnapshot: '',             description: 'Installation labour charge',                          unitCostPrice: 0,   labourCost: 0,   marginPercent: 40, manualSellPrice: 110, taxable: true, notes: '' },
  { id: 'si-6', name: 'Pelmet Supply & Install',         productTypeId: 'pt-10', productNameSnapshot: 'Pelmet',       description: 'Fabric pelmet, custom made, supply and install',      unitCostPrice: 220, labourCost: 80,  marginPercent: 40, manualSellPrice: 460, taxable: true, notes: '' },
  { id: 'si-7', name: 'Removal & Disposal',              productTypeId: null,    productNameSnapshot: '',             description: 'Remove and dispose of existing window coverings',    unitCostPrice: 0,   labourCost: 0,   marginPercent: 40, manualSellPrice: 75,  taxable: true, notes: '' },
  { id: 'si-8', name: 'Somfy Situo 5 Remote',            productTypeId: null,    productNameSnapshot: '',             description: 'Somfy Situo 5-channel remote control',               unitCostPrice: 80,  labourCost: 0,   marginPercent: 40, manualSellPrice: 185, taxable: true, notes: '' },
];

const SEED_QUOTE_TEMPLATES = [
  {
    id: 'qtpl-1',
    name: 'Standard Roller Blind Quote',
    description: 'Default template for roller blind supply and install',
    introMessage: 'Thank you for requesting a quote. Please find our proposal for your roller blind installation below.',
    termsAndConditions: 'A 50% deposit is required upon acceptance. Balance due on completion. Lead time approximately 3–5 weeks. All products are custom-made and non-refundable.',
    depositType: 'Percentage',
    depositValue: 50,
    expiryDays: 30,
    lineItems: [],
    createdAt: '2025-01-01T00:00:00.000Z',
  },
  {
    id: 'qtpl-2',
    name: 'Premium Curtain Quote',
    description: 'Template for premium curtain and track installations',
    introMessage: 'Thank you for the opportunity to quote on your window furnishings. We specialise in premium curtains and tracks and look forward to transforming your space.',
    termsAndConditions: 'A 50% deposit is required upon acceptance. Balance due on completion. Lead time approximately 4–6 weeks. All products are custom-made and non-refundable.',
    depositType: 'Percentage',
    depositValue: 50,
    expiryDays: 30,
    lineItems: [],
    createdAt: '2025-01-01T00:00:00.000Z',
  },
  {
    id: 'qtpl-3',
    name: 'Builder / Developer Package',
    description: 'Multi-room quote for builders and developers',
    introMessage: 'Thank you for choosing Lusso Blinds & Curtains for your development. Please find our competitive pricing below for the complete window furnishing package.',
    termsAndConditions: 'A 50% deposit is required upon acceptance. Balance due 7 days prior to installation. Lead time approximately 4–8 weeks depending on volume. All products are custom-made.',
    depositType: 'Percentage',
    depositValue: 30,
    expiryDays: 14,
    lineItems: [],
    createdAt: '2025-01-01T00:00:00.000Z',
  },
];

const DEFAULT_QUOTE_SETTINGS = {
  businessName: 'Lusso Fashion for Windows',
  businessEmail: 'jobs@lusso.com.au',
  businessPhone: '07 5528 4006',
  // Second number, shown as a "text us" line under the phone. Blank hides it.
  // Kept separate from businessPhone because the landline is what we ask people
  // to call, while this one is the Twilio line a text lands in the CRM on.
  businessPhoneSms: '0485 075 111',
  // FROM-panel details on the customer-facing quote. These render for every
  // viewer (incl. customers on a device with no localStorage) — which is why
  // they are the real details, not placeholders: a customer opening the link on
  // their own phone falls all the way back to this object.
  businessAddress: '3 Crinum Crescent, Southport QLD 4215',
  businessWebsite: 'www.lusso.com.au',
  businessABN: '72 388 582 539',
  defaultExpiryDays: 30,
  defaultDepositType: 'Percentage',
  defaultDepositValue: 50,
  defaultGSTRate: 10,
  includesGST: true,
  // ── What the customer's "what happens next" timeline can say ──────────────
  // Manufacturing lead time, in weeks, for the timeline on the customer quote.
  // Deliberately blank: the step still renders, it just doesn't carry a number.
  // A made-up "4-6 weeks" on a quote becomes a promise someone has to keep.
  leadTimeWeeks: '',
  // Why this quote has an expiry at all, in the customer's words — e.g.
  // "Supplier pricing is reviewed quarterly". Blank renders nothing, which is
  // the right default: an unexplained deadline reads as pressure, and an
  // invented explanation is worse than none.
  expiryReason: '',
  // Short, checkable facts shown as a quiet row by the total — e.g.
  // "Family-owned since 1964", "5-year warranty", "Installed by our own team".
  // Deliberately EMPTY, for the same reason testimonials are: a claim about the
  // business on a customer-facing quote has to be one we can stand behind, and
  // a shipped default would be us inventing it. Add them in Settings.
  trustPoints: [],
  // The warranty, in one line. Blank renders nothing.
  warrantyText: '',
  defaultTerms: 'A 50% deposit is required upon acceptance. Balance due on completion. Lead time is approximately 4–6 weeks from order. All products are custom-made and non-refundable.',
  defaultIntro: 'Thank you for the opportunity to quote on your window furnishings. Please find our detailed proposal below.',
  // Shown in the "To place your order" block on the customer quote.
  orderTerms: 'To accept this quote, click "Accept quotation" below or contact us by phone or email. A 50% deposit is required to confirm your order and book your installation.',
  // The "Terms of trade" card beside the payment details. This used to be
  // hardcoded in the customer quote page and said "balance on booking of
  // installation", contradicting defaultTerms directly above it on the same
  // page. It reads from here now so the two can't disagree. The deposit
  // sentence is prepended automatically from the quote's own deposit terms.
  termsOfTrade: 'Balance is due on completion of installation. Orders for custom-made product cannot be cancelled once in production.',
  // Optional link to a full Terms & Conditions document (PDF/web). Blank hides the link.
  termsAttachmentUrl: '',
  termsAttachmentLabel: 'Download full Terms & Conditions',
  // The published legal pages, linked from every customer quote. Defaults point
  // at the live site; editable in Settings so they can move without a deploy.
  // Blank hides the link rather than rendering one that 404s.
  termsUrl: 'https://lusso.com.au/terms.html',
  privacyUrl: 'https://lusso.com.au/privacy.html',
  // Payment options shown on the customer quote. These are the live account
  // details — they must match the ones on the Xero invoice, or a customer who
  // pays off the quote pays into a different account than the invoice states.
  paymentDetails: {
    bsb: '014 527',
    accountNumber: '498 279 909',
    accountName: 'Lusso Fashion for Windows',
    creditCardNote: 'We also accept Visa and Mastercard over the phone.',
    amexSurchargePercent: 2.5,
  },
  // Real customer testimonials only — add them in Settings → Quote defaults.
  // Deliberately empty: invented reviews on a customer-facing quote are a
  // misrepresentation, so the section simply doesn't render until it has real
  // ones.
  testimonials: [],
  // Two different links: one to WRITE a review (used by the review-request
  // flow), one to READ them (the "See all reviews" link on a quote). Sending a
  // customer who wants to read reviews to the write-a-review form is the kind
  // of small wrongness that costs trust, so they're separate fields. Blank
  // googleReviewsUrl derives the read link from the write link's place id.
  googleReviewUrl: 'https://search.google.com/local/writereview?placeid=ChIJscqHCScFkWsRDQvVRjxuzao',
  googleReviewsUrl: '',
  googleRating: 4.9,
  googleReviewCount: 120,
  quoteNumberPrefix: 'QT-',
  currency: 'AUD',
  showSizesToClient: false,
};

/**
 * The customer-facing link for a quote.
 *
 * The `t` parameter is the quote's public_token and is what actually authorises
 * the page: quote ids are sequential (qnt-1, qnt-4 …), so a link that carried
 * only the id was a link anyone could guess. Never build this URL by hand.
 *
 * @param {object} quote            the quote (needs id + publicToken)
 * @param {object} [opts]
 * @param {string} [opts.origin]    absolute origin; omit for a relative URL
 * @param {boolean} [opts.preview]  staff preview — no tracking, no status change
 */
export const publicQuoteUrl = (quote, { origin = '', preview = false } = {}) => {
  if (!quote?.id) return '';
  const params = new URLSearchParams();
  if (quote.publicToken) params.set('t', quote.publicToken);
  if (preview) params.set('preview', '1');
  const qs = params.toString();
  return `${origin}/quotes/${quote.id}/preview${qs ? `?${qs}` : ''}`;
};

export const getQuotes           = () => (get('lusso_quotes') || []).filter(q => !q.deletedAt);
export const getQuote            = (id) => (get('lusso_quotes') || []).find(q => q.id === id); // raw (includes deleted, for direct URL access)
export const getQuotesByJob      = (jobId) => getQuotes().filter(q => q.jobId === jobId);
export const getQuotesByCustomer = (customerId) => getQuotes().filter(q => q.customerId === customerId);

export const getNextQuoteNumber = () => {
  const n = (get('lusso_quote_counter') || 0) + 1;
  set('lusso_quote_counter', n);
  const settings = getQuoteSettings();
  return `${settings.quoteNumberPrefix}${String(n).padStart(4, '0')}`;
};

export const saveQuote = (quote) => {
  // Re-read the accessory prices out of the price library and snapshot them
  // onto the quote. Snapshot, not a live lookup, for the same reason
  // productNameSnapshot exists: the price a customer was shown must not move
  // under them because someone edited an item afterwards. A re-price in
  // Settings reaches a quote the next time it is saved.
  const motorisationPresets = resolveAccessoryPresets(getPricedItems());

  // Compute and persist totals so DB columns (grand_total, gst_amount, etc.) are always populated.
  // Against the quote's DEFAULTS where the customer hasn't answered yet, or a
  // quote made of "choose one" groups stores a grand_total of $0 and shows up
  // in the list and the pipeline as worth nothing.
  const { subtotal, gst, total } = computeQuoteTotals(
    quote.lineItems || [], quote.depositType, quote.depositValue,
    quote.gstRate, quote.includesGST,
    quoteSelectedIds(quote),
    quote.discountType, quote.discountValue, motorisationPresets,
    quote.motorisationApproval
  );
  const costTotal = (quote.lineItems || []).reduce((s, li) => {
    if (li.unitCostPrice !== undefined) {
      const { totalCost } = calcItemPricing(li.unitCostPrice, li.labourCost, li.marginPercent, li.manualSellPrice, li.quantity);
      return s + totalCost * (Number(li.quantity) || 1);
    }
    // Legacy fallback
    return s + (Number(li.unitPrice) || 0) * (Number(li.quantity) || 1);
  }, 0);

  const list = getQuotes();
  const idx  = list.findIndex(q => q.id === quote.id);
  const now  = new Date().toISOString();
  const enriched = {
    ...quote,
    motorisationPresets,
    totalCost:  Math.round(costTotal * 100) / 100,
    totalSell:  Math.round(subtotal  * 100) / 100,
    gstAmount:  Math.round(gst       * 100) / 100,
    grandTotal: Math.round(total     * 100) / 100,
    createdAt:  quote.createdAt || now,
    updatedAt:  now,
  };
  // Every new quote belongs to a job — create one on the spot if none exists,
  // so work never floats in two places (Option B: the job is the spine).
  if (idx < 0 && !enriched.jobId && enriched.customerId) {
    const job = createJob({
      customerId: enriched.customerId,
      title: enriched.title || 'Quote',
      assignedStaff: enriched.salesperson || '',
      createdBy: enriched.salesperson || 'System',
    });
    enriched.jobId = job.id;
    updateJobStatus(job.id, 'Quote Required', enriched.salesperson || 'System');
  }

  if (idx >= 0) {
    list[idx] = enriched;
  } else {
    list.push(enriched);
  }
  set('lusso_quotes', list);
  db.saveQuote(list[list.findIndex(q => q.id === quote.id)]);
  if(!isTestQuote(enriched))advanceJobStatus(enriched.jobId, 'Quote Required', enriched.salesperson || 'System');
};

// The send endpoint already persisted this verified contact. Mirror it locally
// without repricing the quote or replacing any other fields.
export const recordQuoteContact = (id, contactEmail) => {
  const list = getQuotes(), index = list.findIndex(q => q.id === id);
  if (index < 0) return;
  list[index] = {...list[index], contactEmail};
  set('lusso_quotes', list);
};

export const createQuote = (data) => {
  const id = uuidv4();
  const settings = getQuoteSettings();
  const now = new Date().toISOString();
  const expiry = new Date();
  expiry.setDate(expiry.getDate() + settings.defaultExpiryDays);
  const newNum = getNextQuoteNumber();
  const quote = {
    quoteNumber: newNum,
    revisionInfo: {familyId:id,reference:newNum,revision:1},
    version: 1,
    // The capability token that authorises the customer link. Minted here, not
    // left to the column default, so the link can be built the moment the quote
    // is created — waiting for a round-trip would mean a quote created and sent
    // in one sitting went out with a tokenless (i.e. dead) link.
    publicToken: uuidv4(),
    status: 'Draft',
    title: 'New Quote',
    customerId: null,
    jobId: null,
    measureSheetId: null,
    siteAddress: '',
    introMessage: settings.defaultIntro,
    termsAndConditions: settings.defaultTerms,
    internalNotes: '',
    salesperson: '',
    expiryDate: expiry.toISOString().split('T')[0],
    followUpDate: null,
    depositType: settings.defaultDepositType,
    depositValue: settings.defaultDepositValue,
    includesGST: settings.includesGST,
    gstRate: settings.defaultGSTRate,
    sentAt: null,
    viewedAt: null,
    acceptedAt: null,
    declinedAt: null,
    acceptedBy: null,
    lineItems: [],
    comments: [],
    ...data,
    id,
    activity: [{ id: uuidv4(), type: 'created', note: 'Quote created', user: data.salesperson || 'System', createdAt: now }],
    createdAt: now,
    updatedAt: now,
  };
  saveQuote(quote);
  return quote;
};

export const addQuoteActivity = (quoteId, type, note, user = 'System') => {
  const list = getQuotes();
  const idx  = list.findIndex(q => q.id === quoteId);
  if (idx < 0) return;
  const entry = { id: uuidv4(), type, note, user, createdAt: new Date().toISOString() };
  list[idx].activity = [entry, ...(list[idx].activity || [])];
  list[idx].updatedAt = entry.createdAt;
  set('lusso_quotes', list);
  db.saveQuote(list[idx]); // activity is app-only but updatedAt changes — needed to bump updated_at in DB
};

export const sendQuote = (quoteId, user = 'System') => {
  const list = getQuotes();
  const idx  = list.findIndex(q => q.id === quoteId);
  if (idx < 0) return;
  const q = list[idx];
  if(isTestQuote(q))throw new Error('TEST quotes cannot be published or sent.');
  const now = new Date().toISOString();
  const firstSend = !q.sentAt;
  // Anchor the expiry countdown to the send date (not the draft's created date),
  // preserving the configured validity window. Only on the first send, so
  // resending a reminder doesn't reset or extend the customer's deadline.
  const sentAt = q.sentAt || now;
  let expiryDate = q.expiryDate;
  if (firstSend) {
    const DAY = 86400000;
    const created = q.createdAt ? new Date(q.createdAt).getTime() : NaN;
    const prevExp = q.expiryDate ? new Date(q.expiryDate).getTime() : NaN;
    let validityDays = getQuoteSettings().defaultExpiryDays || 30;
    if (Number.isFinite(created) && Number.isFinite(prevExp)) {
      const d = Math.round((prevExp - created) / DAY);
      if (d > 0) validityDays = d; // keep any custom window the draft had
    }
    const exp = new Date(sentAt);
    exp.setDate(exp.getDate() + validityDays);
    expiryDate = exp.toISOString().split('T')[0];
  }
  list[idx] = { ...q, status: 'Sent', sentAt, expiryDate, updatedAt: now };
  const entry = { id: uuidv4(), type: 'sent', note: 'Quote sent to customer', user, createdAt: now };
  list[idx].activity = [entry, ...(list[idx].activity || [])];
  set('lusso_quotes', list);
  db.saveQuote(list[idx]);
  advanceJobStatus(list[idx].jobId, 'Quoted', user);
  return list[idx];
};

export const markQuoteViewed = (quoteId) => {
  const list = getQuotes();
  const idx  = list.findIndex(q => q.id === quoteId);
  if (idx < 0 || list[idx].viewedAt) return list[idx];
  const now = new Date().toISOString();
  list[idx] = { ...list[idx], status: list[idx].status === 'Sent' ? 'Viewed' : list[idx].status, viewedAt: now, updatedAt: now };
  const entry = { id: uuidv4(), type: 'viewed', note: 'Customer opened the quote', user: 'Customer', createdAt: now };
  list[idx].activity = [entry, ...(list[idx].activity || [])];
  set('lusso_quotes', list);
  db.saveQuote(list[idx]);
  return list[idx];
};

export const acceptQuote = (quoteId, acceptanceInfo = {}, selectedLineItemIds = null) => {
  const list = getQuotes();
  const idx  = list.findIndex(q => q.id === quoteId);
  if (idx < 0) return null;
  if(isTestQuote(list[idx]))throw new Error('TEST quotes cannot be accepted.');
  const now = new Date().toISOString();
  const info = { ...acceptanceInfo, acceptedAt: now };
  const updated = { ...list[idx], status: 'Accepted', acceptedAt: now, acceptedBy: info, updatedAt: now };
  // Persist the customer's chosen optional/upgrade items so the accepted quote's
  // grandTotal and every downstream figure include the add-ons they agreed to
  // buy (and the business can see which were chosen).
  if (Array.isArray(selectedLineItemIds)) {
    updated.selectedLineItemIds = selectedLineItemIds;
    // Motorisation accessories stop being derived at this point and become
    // real lines. Up to here they could change with every click; now the
    // customer has agreed to a specific set of motors, so the remotes and
    // chargers that set implies have to be ON the quote — the purchase order,
    // the Xero invoice and the installer's paperwork all read line_items and
    // know nothing about the rule.
    //
    // Only while the rule is still live, though. On a quote where someone was
    // asked and said no — or was never asked and the suggestion is still
    // sitting there — materialising here would add the handsets at the one
    // moment nobody is looking, which is exactly what the gate exists to stop.
    // The gate makes this a no-op in those cases anyway; it is spelled out
    // because acceptance is the last chance to get it wrong.
    updated.lineItems = withMotorisationAccessories(
      updated.lineItems || [], selectedLineItemIds, updated.motorisationPresets,
      updated.motorisationApproval);
    const { subtotal, gst, total } = computeQuoteTotals(
      updated.lineItems, updated.depositType, updated.depositValue,
      updated.gstRate, updated.includesGST, selectedLineItemIds,
      updated.discountType, updated.discountValue, updated.motorisationPresets,
      updated.motorisationApproval
    );
    updated.totalSell  = Math.round(subtotal * 100) / 100;
    updated.gstAmount  = Math.round(gst      * 100) / 100;
    updated.grandTotal = Math.round(total    * 100) / 100;
  }
  const entry = { id: uuidv4(), type: 'accepted', note: `Quote accepted by ${info.name || 'customer'}`, user: info.name || 'Customer', createdAt: now };
  updated.activity = [entry, ...(updated.activity || [])];
  list[idx] = updated;
  set('lusso_quotes', list);
  db.saveQuote(updated);
  advanceJobStatus(updated.jobId, 'Approved', info.name || 'Customer');
  return updated;
};

/**
 * Reverse an acceptance — for a quote accepted by mistake, or where the
 * customer pulled out before anything was invoiced.
 *
 * Refuses once a Xero invoice exists: unaccepting then would leave an invoice
 * in Xero with no accepted quote behind it, which is the kind of silent
 * mismatch that only surfaces at reconciliation. Void or delete the invoice in
 * Xero first.
 *
 * Returns { ok: false, reason } rather than throwing, so the caller can explain
 * precisely why nothing happened.
 */
export const unacceptQuote = (quoteId, user = 'System') => {
  const list = getQuotes();
  const idx  = list.findIndex(q => q.id === quoteId);
  if (idx < 0) return { ok: false, reason: 'not_found' };

  const q = list[idx];
  if (q.status !== 'Accepted')  return { ok: false, reason: 'not_accepted' };
  if (q.xeroInvoiceId)          return { ok: false, reason: 'has_invoice', invoiceNumber: q.xeroInvoiceNumber };

  const now = new Date().toISOString();
  // Same fallback as reactivateQuote: return the quote to wherever it was
  // before acceptance, so the customer link starts serving again.
  const status = q.sentAt ? (q.viewedAt ? 'Viewed' : 'Sent') : 'Draft';

  // selectedLineItemIds and the totals derived from them are deliberately kept:
  // they record what the customer actually chose, and re-accepting recomputes
  // them anyway. Wiping them here would silently change the quote's value.
  const updated = { ...q, status, acceptedAt: null, acceptedBy: null, updatedAt: now };
  const entry = { id: uuidv4(), type: 'unaccepted', note: 'Acceptance reversed — quote is live again', user, createdAt: now };
  updated.activity = [entry, ...(updated.activity || [])];
  list[idx] = updated;
  set('lusso_quotes', list);
  db.saveQuote(updated);

  // Acceptance pushed the job to Approved. Only pull it back if nothing has
  // happened since — if the job has already moved on to Ordered or beyond,
  // reversing it would rewrite real progress.
  const job = updated.jobId ? getJob(updated.jobId) : null;
  let jobReverted = false;
  if (job?.status === 'Approved') {
    updateJobStatus(updated.jobId, 'Quoted', user);
    jobReverted = true;
  }

  return { ok: true, quote: updated, status, jobReverted, jobStatus: job?.status ?? null };
};

export const declineQuote = (quoteId, reason = '') => {
  const list = getQuotes();
  const idx  = list.findIndex(q => q.id === quoteId);
  if (idx < 0) return null;
  const now = new Date().toISOString();
  list[idx] = { ...list[idx], status: 'Declined', declinedAt: now, updatedAt: now };
  const entry = { id: uuidv4(), type: 'declined', note: reason ? `Quote declined: ${reason}` : 'Quote declined by customer', user: 'Customer', createdAt: now };
  list[idx].activity = [entry, ...(list[idx].activity || [])];
  set('lusso_quotes', list);
  db.saveQuote(list[idx]);
  return list[idx];
};

// Reactivate an expired (or overdue) quote — give it a fresh expiry window from
// today and return it to the live pipeline so the customer can view/accept it
// again. Never-sent quotes stay Draft; already-sent ones go back to Sent/Viewed.
export const reactivateQuote = (quoteId, days = null, user = 'System') => {
  const list = getQuotes();
  const idx  = list.findIndex(q => q.id === quoteId);
  if (idx < 0) return null;
  const q = list[idx];
  if(isTestQuote(q))throw new Error('TEST quotes cannot be published or sent.');
  const now = new Date().toISOString();
  const validityDays = days || getQuoteSettings().defaultExpiryDays || 30;
  const exp = new Date(now);
  exp.setDate(exp.getDate() + validityDays);
  const expiryDate = exp.toISOString().split('T')[0];
  const status = q.sentAt ? (q.viewedAt ? 'Viewed' : 'Sent') : 'Draft';
  list[idx] = { ...q, status, expiryDate, updatedAt: now };
  const entry = { id: uuidv4(), type: 'reactivated', note: `Quote reactivated — valid again until ${expiryDate}`, user, createdAt: now };
  list[idx].activity = [entry, ...(list[idx].activity || [])];
  set('lusso_quotes', list);
  db.saveQuote(list[idx]);
  advanceJobStatus(list[idx].jobId, 'Quoted', user);
  return list[idx];
};

// Take a live quote offline so it can be edited privately — reverts it to a
// Draft (the public link stops serving it) and resets the send cycle, so the
// next Send re-issues it fresh with a new expiry window starting from that send.
export const takeQuoteOffline = (quoteId, user = 'System') => {
  const list = getQuotes();
  const idx  = list.findIndex(q => q.id === quoteId);
  if (idx < 0) return null;
  const now = new Date().toISOString();
  list[idx] = { ...list[idx], status: 'Draft', sentAt: null, viewedAt: null, updatedAt: now };
  const entry = { id: uuidv4(), type: 'offline', note: 'Quote taken offline for editing', user, createdAt: now };
  list[idx].activity = [entry, ...(list[idx].activity || [])];
  set('lusso_quotes', list);
  db.saveQuote(list[idx]);
  return list[idx];
};

export async function prepareQuoteRevision(quoteId, changes) {
  if (!supabase) throw new Error('Connect to the internet before editing a sent quote.');
  const {data,error} = await supabase.rpc('prepare_quote_revision', {p_source_id:quoteId,p_changes:changes});
  if (error) throw error;
  if (!data?.id) throw new Error('The working draft could not be opened. Please try again.');
  const saved = fromDb(data), list = getQuotes().filter(q => q.id !== saved.id);
  set('lusso_quotes', [...list,saved]);
  return saved;
}

// Publish only the same saved draft the staff member just reviewed.
export async function publishQuoteRevisionToLink(quote) {
  if (!supabase || !quote?.id || !quote?.updatedAt) throw new Error('Reconnect and save the draft before publishing.');
  if (isTestQuote(quote)) throw new Error('TEST quotes cannot be published.');
  const {data,error}=await supabase.rpc('publish_quote_revision_to_link',{p_id:quote.id,p_expected_updated_at:quote.updatedAt});
  if(error)throw new Error(error.message);
  if(data?.id!==quote.id || data.status!=='Sent' || !data.sent_at) throw new Error('Lusso could not confirm the update. Check the customer version before trying again.');
  const saved=fromDb(data);
  set('lusso_quotes',(get('lusso_quotes') || []).map(row=>row.id===saved.id?saved:row));
  return saved;
}

export const duplicateQuote = (quoteId, overrides = {}) => {
  const original = getQuote(quoteId);
  if (!original) return null;
  const now = new Date().toISOString();
  const settings = getQuoteSettings();
  const expiry = new Date();
  expiry.setDate(expiry.getDate() + settings.defaultExpiryDays);
  const copyId = uuidv4(), copyNumber = overrides.quoteNumber || getNextQuoteNumber();
  const dupe = {
    ...original,
    id: copyId,
    // A copy is a different quote and must never share the original's customer
    // link — otherwise the same token would open two different quotes.
    publicToken: uuidv4(),
    quoteNumber: copyNumber,
    revisionInfo: overrides.revisionInfo || {familyId:copyId,reference:copyNumber,revision:1},
    version: 1,
    status: 'Draft',
    sentAt: null, viewedAt: null, acceptedAt: null, declinedAt: null,
    acceptedBy: null,
    expiryDate: expiry.toISOString().split('T')[0],
    followUpDate: null,
    lineItems: original.lineItems.map(li => ({ ...li, id: uuidv4() })),
    activity: [{ id: uuidv4(), type: 'created', note: overrides.revisionInfo ? `Working draft for ${quoteReference(original)}` : `Duplicated from ${quoteReference(original)}`, user: 'System', createdAt: now }],
    comments: [],
    createdAt: now,
    updatedAt: now,
    // Drop the attached plan. Its images live under the ORIGINAL quote's path,
    // so carrying the reference across would make removing it from the copy
    // delete the original's plan too. Re-attach on the duplicate if it's wanted.
    planSnapshot: null,
    // Clear all Xero fields — the duplicate is a fresh quote, not linked to any invoice
    xeroInvoiceId: null,
    xeroInvoiceNumber: null,
    xeroInvoiceStatus: null,
    xeroInvoiceUrl: null,
    xeroInvoiceCreatedAt: null,
    xeroInvoiceCreatedBy: null,
    xeroLastSyncedAt: null,
    ...overrides,
  };
  saveQuote(dupe);
  return dupe;
};

export const addQuoteComment = (quoteId, type, author, message) => {
  const list = getQuotes();
  const idx  = list.findIndex(q => q.id === quoteId);
  if (idx < 0) return;
  const comment = { id: uuidv4(), type, author, message, createdAt: new Date().toISOString() };
  list[idx].comments = [...(list[idx].comments || []), comment];
  list[idx].updatedAt = comment.createdAt;
  set('lusso_quotes', list);
  db.saveQuote(list[idx]); // comments is now a real DB column — must sync
  return comment;
};

// Remove an unsent draft only. Conditional server update prevents a concurrent
// send from being deleted. Plan snapshots may be shared with the sent version.
export const deleteDraftQuote = async (quoteId, jobId, deletedBy = 'Staff') => {
  const quote = getQuote(quoteId);
  if (quote?.jobId !== jobId || !canDeleteDraftQuote(quote)) throw new Error('Only an unsent draft from this project can be deleted.');
  if (!supabase) throw new Error('Connect to Lusso before deleting this draft.');
  const now = new Date().toISOString();
  const {data, error} = await supabase.from('quotes').update({deleted_at:now})
    .eq('id',quoteId).eq('job_id',jobId).eq('status','Draft').is('sent_at',null)
    .is('first_opened_at',null).is('accepted_at',null).is('deleted_at',null).select('id');
  if (error) throw new Error('Could not delete the draft. Please try again.');
  if (data?.length !== 1) throw new Error('This quote changed or was already removed. Refresh before trying again.');
  const all = get('lusso_quotes') || [];
  set('lusso_quotes', all.map(q => q.id === quoteId ? {...q,deletedAt:now,deletedBy,updatedAt:now} : q));
  window.dispatchEvent(new CustomEvent('lusso:data-changed'));
};

export const deleteQuote = (quoteId, deletedBy = 'System') => {
  const all = get('lusso_quotes') || [];
  const idx = all.findIndex(q => q.id === quoteId);
  if (idx < 0) return;
  const now = new Date().toISOString();
  const { planSnapshot } = all[idx];
  all[idx] = { ...all[idx], deletedAt: now, deletedBy, updatedAt: now };
  set('lusso_quotes', all);
  // Hard-delete from Supabase — fires Realtime DELETE event on all other devices instantly.
  db.deleteQuote(quoteId);
  // The quote row is gone, so its plan images would be orphaned in a PUBLIC
  // bucket — still reachable by anyone holding a link. Take them down with it.
  if (planSnapshot) removeQuotePlan(planSnapshot);
};

export const bulkDeleteQuotes = (ids, deletedBy = 'Admin') => {
  ids.forEach(id => deleteQuote(id, deletedBy));
};

// ─── Xero helpers ──────────────────────────────────────────────────────────────

/**
 * Update a quote in localStorage after a Xero invoice is created or synced.
 * Called from the UI after the Edge Function returns successfully.
 */
export const updateQuoteXeroInvoice = (quoteId, {
  xeroInvoiceId,
  xeroInvoiceNumber,
  xeroInvoiceStatus,
  xeroInvoiceUrl,
  xeroInvoiceCreatedAt,
  xeroInvoiceCreatedBy,
  xeroLastSyncedAt,
} = {}) => {
  const all = get('lusso_quotes') || [];
  const idx = all.findIndex(q => q.id === quoteId);
  if (idx < 0) return;
  const now = new Date().toISOString();
  all[idx] = {
    ...all[idx],
    ...(xeroInvoiceId        != null && { xeroInvoiceId }),
    ...(xeroInvoiceNumber    != null && { xeroInvoiceNumber }),
    ...(xeroInvoiceStatus    != null && { xeroInvoiceStatus }),
    ...(xeroInvoiceUrl       != null && { xeroInvoiceUrl }),
    ...(xeroInvoiceCreatedAt != null && { xeroInvoiceCreatedAt }),
    ...(xeroInvoiceCreatedBy != null && { xeroInvoiceCreatedBy }),
    xeroLastSyncedAt: xeroLastSyncedAt ?? now,
    updatedAt: now,
  };
  set('lusso_quotes', all);
  db.saveQuote(all[idx]); // was local-only — persist the Xero invoice linkage
  window.dispatchEvent(new CustomEvent('lusso:data-changed'));
};

/**
 * Update a customer record in localStorage after linking a Xero contact.
 */
export const updateCustomerXeroContact = (customerId, { xeroContactId, xeroContactName }) => {
  const all = get('lusso_customers') || [];
  const idx = all.findIndex(c => c.id === customerId);
  if (idx < 0) return;
  const now = new Date().toISOString();
  all[idx] = { ...all[idx], xeroContactId, xeroContactName, xeroLastSyncedAt: now, updatedAt: now };
  set('lusso_customers', all);
  db.saveCustomer(all[idx]);
  window.dispatchEvent(new CustomEvent('lusso:data-changed'));
};

// ─── Saved Items ──────────────────────────────────────────────────────────────

export const getSavedItems = () => get('lusso_saved_items') || [];
export const saveSavedItem = (item) => {
  const list = getSavedItems();
  const idx  = list.findIndex(i => i.id === item.id);
  if (idx >= 0) list[idx] = { ...item, updatedAt: new Date().toISOString() };
  else list.push({ ...item, id: item.id || uuidv4(), createdAt: new Date().toISOString(), updatedAt: new Date().toISOString() });
  set('lusso_saved_items', list);
};
export const deleteSavedItem = (id) => set('lusso_saved_items', getSavedItems().filter(i => i.id !== id));

// ─── Quote Templates ──────────────────────────────────────────────────────────

export const getQuoteTemplates  = () => get('lusso_quote_templates') || [];
export const getQuoteTemplate   = (id) => getQuoteTemplates().find(t => t.id === id);
export const saveQuoteTemplate  = (tpl) => {
  const list = getQuoteTemplates();
  const idx  = list.findIndex(t => t.id === tpl.id);
  if (idx >= 0) list[idx] = { ...tpl, updatedAt: new Date().toISOString() };
  else list.push({ ...tpl, id: tpl.id || uuidv4(), createdAt: new Date().toISOString(), updatedAt: new Date().toISOString() });
  set('lusso_quote_templates', list);
};
export const deleteQuoteTemplate = (id) => set('lusso_quote_templates', getQuoteTemplates().filter(t => t.id !== id));

// ─── Quote Settings ───────────────────────────────────────────────────────────

/**
 * Saved settings, with the defaults filling any gap.
 *
 * This used to be `saved || DEFAULTS` — the saved row wholesale, or the
 * defaults wholesale. Once settings had been saved once (every real install),
 * any field ADDED to DEFAULT_QUOTE_SETTINGS afterwards was simply absent
 * forever, because the saved object had no key for it. New settings silently
 * did nothing, which is how the terms and privacy links failed to appear.
 *
 * Merging means a key the user has deliberately cleared stays cleared (the
 * saved empty string wins), while a key they have never seen picks up its
 * default. paymentDetails is merged one level deeper for the same reason.
 */
export const getQuoteSettings = () => {
  const saved = get('lusso_quote_settings');
  if (!saved) return DEFAULT_QUOTE_SETTINGS;
  return {
    ...DEFAULT_QUOTE_SETTINGS,
    ...saved,
    paymentDetails: { ...(DEFAULT_QUOTE_SETTINGS.paymentDetails || {}), ...(saved.paymentDetails || {}) },
  };
};

/**
 * The link a customer follows to READ our Google reviews.
 *
 * Falls back to deriving it from the write-a-review URL's place id, so a
 * settings row that only ever stored the write link (every existing one) still
 * sends someone who wants to read reviews to the reviews, not to a blank
 * "rate us" form.
 */
export const googleReviewsLink = (settings = {}) => {
  if (settings.googleReviewsUrl) return settings.googleReviewsUrl;
  const id = /placeid=([^&]+)/.exec(settings.googleReviewUrl || '')?.[1];
  return id ? `https://search.google.com/local/reviews?placeid=${id}` : '';
};

/**
 * How each operation / track type reads on a customer's quote.
 *
 * Built-in defaults, overridden by whatever is set in Settings → Quote Wording.
 * Kept in the quote-settings blob so it syncs to the team the same way the
 * business details do — every quote should describe a KAW track the same way,
 * whoever wrote it.
 *
 * An empty string is a deliberate "say nothing", and is honoured: it removes a
 * built-in default rather than falling back to it.
 */
export const getOperationWords = () => {
  const saved = getQuoteSettings().operationWords || {};
  const merged = { ...OPERATION_WORDS };
  Object.entries(saved).forEach(([code, phrase]) => {
    const key = operationKey(code);
    if (!key) return;
    const v = String(phrase ?? '').trim();
    if (v) merged[key] = v; else delete merged[key];
  });
  return merged;
};

/** Save one code → phrase pairing. Pass '' to say nothing for that code. */
export const setOperationWord = (code, phrase) => {
  const key = operationKey(code);
  if (!key) return getQuoteSettings();
  const operationWords = { ...(getQuoteSettings().operationWords || {}) };
  operationWords[key] = String(phrase ?? '').trim();
  return saveQuoteSettings({ operationWords });
};

/**
 * Fabric keyword → the word the customer reads, same override rules as above.
 *
 * This is the one that carries roller blinds: their operation is usually
 * blank, so "Kleen screen ivory" is the only thing on the line that says what
 * the blind actually does.
 */
export const getFabricWords = () => {
  const saved = getQuoteSettings().fabricWords || {};
  const merged = { ...FABRIC_WORDS };
  Object.entries(saved).forEach(([word, phrase]) => {
    const key = operationKey(word);
    if (!key) return;
    const v = String(phrase ?? '').trim();
    if (v) merged[key] = v; else delete merged[key];
  });
  return merged;
};

/** Save one fabric keyword → phrase pairing. Pass '' to drop the keyword. */
export const setFabricWord = (word, phrase) => {
  const key = operationKey(word);
  if (!key) return getQuoteSettings();
  const fabricWords = { ...(getQuoteSettings().fabricWords || {}) };
  fabricWords[key] = String(phrase ?? '').trim();
  return saveQuoteSettings({ fabricWords });
};

/** Both wording maps, as describeLine wants them. */
export const getQuoteWording = () => ({
  operationWords: getOperationWords(),
  fabricWords: getFabricWords(),
});

/** Save only the edited fields against the latest shared row, and confirm it landed. */
export const saveSharedQuoteSettings = async (patch) => {
  const result = await db.saveBusinessSettings(patch, { partial: true });
  if (!result?.ok) throw new Error(result?.reasons?.join('; ') || 'Could not save shared quote settings');
  const merged = { ...getQuoteSettings(), ...patch };
  set('lusso_quote_settings', merged);
  return merged;
};

export const saveQuoteSettings = (s) => {
  const merged = { ...getQuoteSettings(), ...s };
  set('lusso_quote_settings', merged);
  // Mirror to Supabase so the public customer quote page — which runs on the
  // customer's own device, with no localStorage — shows the real business and
  // payment details instead of falling back to the defaults.
  db.saveBusinessSettings?.(merged);
  return merged;
};

/**
 * Quote settings for the public customer quote page, read from Supabase.
 * Falls back to the local copy (and then the defaults) so the page still
 * renders if the fetch fails.
 */
export const fetchPublicQuoteSettings = async () => {
  const remote = await db.getBusinessSettings?.();
  const local  = getQuoteSettings();
  if (!remote) return local;
  return {
    ...local,
    ...remote,
    // Nested objects must merge, not replace, or a partially-filled remote row
    // would blank out payment details the local copy still has.
    paymentDetails: { ...(local.paymentDetails || {}), ...(remote.paymentDetails || {}) },
  };
};

// ─── Message Presets ──────────────────────────────────────────────────────────

export const DEFAULT_MESSAGE_PRESETS = {
  ...DEFAULT_FOLLOW_UP_PRESETS,
  quoteEmailIntro: `Thank you for your enquiry. Please find your personalised quote from Lusso attached below.\n\nClick the button to view the full quote online, including pricing, product details and payment options. If you have any questions or would like to make any changes, please don't hesitate to get in touch — we're happy to help.\n\nWe look forward to working with you.`,
  quoteIntroMessage: `Thank you for choosing Lusso. Please find your quote below. All prices include GST. This quote is valid for 30 days from the date of issue.\n\nIf you have any questions, please contact us and we'll be happy to assist.`,
  quoteTerms: `• A 50% deposit is required to confirm your order.\n• Balance is due upon completion of installation.\n• Lead times are estimates only and subject to supplier availability.\n• All products remain the property of Lusso until paid in full.\n• Cancellations after order placement may incur a restocking fee.\n• Lusso is not liable for delays caused by third parties or circumstances beyond our control.`,
  quoteFollowUpIntro: `I wanted to follow up on the quote we sent you — I've included it again below so it's easy to find.\n\nNothing has changed in it, and it's still valid. If you'd like anything adjusted — a different fabric, a change to the sizes, or a revised scope — just let me know and I'll rework it for you.\n\nIf now isn't the right time, that's no problem at all. Just reply and let me know, and I'll follow up again later.`,
  smsFollowUp: `Hi {name}, just following up on the quote we sent you for your window treatments. Happy to answer any questions or make any changes. Give us a call or reply here 😊`,
  smsAppointmentReminder: `Hi {name}, this is a reminder of your appointment with Lusso tomorrow. Please let us know if you need to reschedule. See you then!`,
  smsQuoteDelivery: DEFAULT_QUOTE_DELIVERY_SMS,
  smsQuoteReady: `Hi {name}, your quote from Lusso is ready to view. Click here to see the details: {link}`,
  smsOrderConfirmed: `Hi {name}, great news — your order has been confirmed! We'll be in touch soon with your installation date. Thanks for choosing Lusso 🎉`,
  smsInstallationBooked: `Hi {name}, your installation has been booked for {date}. Our team will arrive between {time}. Please ensure access to the property. See you then!`,
};

// Stored as ROWS (`lusso_message_preset_rows`, synced to `message_presets`)
// rather than the single object they used to live in. Two reasons, in order of
// how much they cost us:
//
//  1. The object was localStorage-only, so "default messages used across quotes,
//     emails and SMS" meant a different set of messages on every device. The
//     PO presets in the next card on the same Settings page synced; these did
//     not, and nothing on screen said so.
//  2. The sync layer moves arrays of records keyed by id, and a nested blob
//     would make two people editing different presets overwrite each other
//     wholesale — the same failure that cost us the public business_settings
//     row for two months.
//
// The row id IS the preset key ('quoteEmailIntro', 'smsQuoteReady', …), so an
// edit to one preset can never carry a stale copy of another. The read API
// still hands back the flat object, so QuoteBuilder, quoteDelivery and the
// Comms tab are unchanged.
const MSG_PRESET_ROWS   = 'lusso_message_preset_rows';
const MSG_PRESET_LEGACY = 'lusso_message_presets';

// One-time lift of the old per-device object into rows, pushing the rescued
// presets up so the wording someone has been using for months becomes the
// team's rather than vanishing the moment this ships. The legacy key is cleared
// afterwards so it can never run twice.
//
// Whoever opens Settings first wins a genuine conflict here, which is the
// honest outcome: before this there was no shared answer to converge on, only
// N private ones.
let msgRowsMigrated = false;
const migrateMessagePresets = () => {
  if (msgRowsMigrated) return;
  msgRowsMigrated = true;
  const legacy = get(MSG_PRESET_LEGACY);
  if (!legacy || typeof legacy !== 'object' || Array.isArray(legacy)) return;
  const existing = get(MSG_PRESET_ROWS) || [];
  const have = new Set(existing.map(r => r.id));
  const now = new Date().toISOString();
  const added = [];
  for (const [key, body] of Object.entries(legacy)) {
    // An explicit '' is a deliberate "say nothing" and is carried across; only
    // a key that was never set is skipped.
    if (body === undefined || body === null || have.has(key)) continue;
    const row = { id: key, body: String(body), createdAt: now, updatedAt: now };
    added.push(row);
    db.saveMessagePreset?.(row);
  }
  if (added.length) set(MSG_PRESET_ROWS, [...existing, ...added]);
  try { localStorage.removeItem(MSG_PRESET_LEGACY); } catch { /* private mode */ }
};

// Rows that pre-date the sync (migrated on an earlier load, or saved while
// offline) are not in the outbox and would otherwise sit on one device forever.
// Push them once per session; upsert is keyed by id so re-sending is harmless.
let msgPresetsPushed = false;
const pushLegacyMessagePresets = () => {
  if (msgPresetsPushed) return;
  msgPresetsPushed = true;
  for (const row of get(MSG_PRESET_ROWS) || []) {
    if (row?.id) db.saveMessagePreset?.(row);
  }
};

const messagePresetRows = () => {
  migrateMessagePresets();
  pushLegacyMessagePresets();
  return get(MSG_PRESET_ROWS) || [];
};

/**
 * Every preset, as { key: text }, with the built-in defaults filling any gap.
 *
 * A stored empty string wins over its default — that is how a preset is turned
 * off — so rows are spread in regardless of whether the body is blank. Only the
 * absence of a row falls back.
 */
export const getMessagePresets = () => {
  const saved = {};
  for (const r of messagePresetRows()) {
    if (r?.id) saved[r.id] = String(r.body ?? '');
  }
  return { ...DEFAULT_MESSAGE_PRESETS, ...saved };
};

/**
 * Drop a preset's override so it falls back to its built-in default.
 *
 * A real delete, not a write of the current default text. Storing the default
 * would freeze today's wording into the database, and any later correction to
 * a shipped default would then never reach anyone who had pressed Reset.
 */
export const resetMessagePreset = (key) => {
  const rows = messagePresetRows();
  const next = rows.filter(r => r.id !== key);
  if (next.length === rows.length) return getMessagePresets();
  set(MSG_PRESET_ROWS, next);
  db.deleteMessagePreset?.(key);
  return getMessagePresets();
};

/** Save one or more presets. Only the keys passed in are written. */
export const saveMessagePresets = (patch) => {
  const rows = [...messagePresetRows()];
  const now = new Date().toISOString();
  for (const [key, body] of Object.entries(patch || {})) {
    if (body === undefined) continue;
    const idx = rows.findIndex(r => r.id === key);
    const row = idx >= 0
      ? { ...rows[idx], body: String(body ?? ''), updatedAt: now }
      : { id: key, body: String(body ?? ''), createdAt: now, updatedAt: now };
    if (idx >= 0) rows[idx] = row; else rows.push(row);
    db.saveMessagePreset?.(row);
  }
  set(MSG_PRESET_ROWS, rows);
  return getMessagePresets();
};

// The SMS presets, in the order they're offered as quick messages in the Comms
// tab. These used to be editable in Settings and read by nothing at all — the
// Comms tab had its own hard-coded copies, so editing a preset changed nothing
// anybody ever received.
export const SMS_PRESET_KEYS = [
  { key: 'smsFollowUp',            label: 'Follow-up' },
  { key: 'smsQuoteReady',          label: 'Quote ready' },
  { key: 'smsAppointmentReminder', label: 'Appointment reminder' },
  { key: 'smsOrderConfirmed',      label: 'Order confirmed' },
  { key: 'smsInstallationBooked',  label: 'Installation booked' },
];

export const getSmsPresets = () => {
  const presets = getMessagePresets();
  return SMS_PRESET_KEYS
    .map(({ key, label }) => ({ key, label, template: presets[key] || '' }))
    .filter(p => p.template.trim());
};

/**
 * Substitute {name}, {link}, {date}, {time} in a message preset.
 *
 * Placeholders we have no value for are deliberately left in the text rather
 * than blanked. The composer shows the result before it goes, so a visible
 * "{link}" is a prompt to fill it in — whereas a silent blank produces
 * "see the details: " and sends it to the customer like that.
 */
export const fillMessageTemplate = (template, vars = {}) => {
  let out = String(template ?? '');
  for (const [key, value] of Object.entries(vars)) {
    if (value === undefined || value === null || value === '') continue;
    out = out.replaceAll(`{${key}}`, String(value));
  }
  return out;
};

/** Placeholders still unfilled in a message — what staff must complete. */
export const unfilledPlaceholders = (text) =>
  [...new Set((String(text ?? '').match(/\{[a-z]+\}/gi) || []))];

// ─── Curtain Calculator Rates ─────────────────────────────────────────────────
// The rate card behind lib/curtainCalc.js — fullness multipliers, making and
// track rates, the Oslo price bands and the fitting scale.
//
// Kept OUT of quote settings on purpose: those mirror to business_settings,
// which the public customer quote page reads anonymously. These are supplier
// cost rates, so they live in their own table (readable by staff only).

const CURTAIN_RATES_ID = 'default';

/** The stored rate card, merged over the defaults. Always safe to call. */
export const getCurtainRates = () => {
  const row = (get('lusso_curtain_rates') || []).find(r => r.id === CURTAIN_RATES_ID);
  return mergeCurtainRates(row?.rates);
};

/** Only the fields that have been explicitly overridden (what's in the table). */
export const getCurtainRatesRaw = () =>
  (get('lusso_curtain_rates') || []).find(r => r.id === CURTAIN_RATES_ID)?.rates || {};

export const saveCurtainRates = (rates) => {
  const row = { id: CURTAIN_RATES_ID, rates, updatedAt: new Date().toISOString() };
  set('lusso_curtain_rates', [row]);
  db.saveCurtainRates?.(row);
  return mergeCurtainRates(rates);
};

/** Back to the workbook's original rates. */
export const resetCurtainRates = () => saveCurtainRates({});

// ─── Priced Items Library ─────────────────────────────────────────────────────

export const getPricedItems      = () => get('lusso_priced_items') || [];
export const getPricedItem       = (id) => getPricedItems().find(p => p.id === id);
export const deletePricedItem    = (id) => {
  set('lusso_priced_items', getPricedItems().filter(p => p.id !== id));
  db.deletePricedItem(id);
};

export const savePricedItem = (item) => {
  const list = getPricedItems();
  const idx  = list.findIndex(p => p.id === item.id);
  const now  = new Date().toISOString();
  if (idx >= 0) list[idx] = { ...item, updatedAt: now };
  else list.push({ ...item, id: item.id || uuidv4(), createdAt: now, updatedAt: now });
  set('lusso_priced_items', list);
  db.savePricedItem(list[list.findIndex(p => p.id === item.id)]);
};

export const getPricedItemBatches = () => get('lusso_priced_item_batches') || [];
export const getPricedItemBatch   = (id) => getPricedItemBatches().find(b => b.id === id);

export const savePricedItemBatch = (batch) => {
  const batches = getPricedItemBatches();
  const idx = batches.findIndex(b => b.id === batch.id);
  if (idx >= 0) batches[idx] = batch; else batches.unshift(batch);
  set('lusso_priced_item_batches', batches);
  db.savePricedItemBatch(batch);
  return batch;
};

export const createPricedItemBatch = (fileName, totalRows) => {
  const batch = {
    id: uuidv4(),
    fileName,
    uploadedBy: 'Admin',
    source: 'Quotient Priced Items CSV Import',
    status: 'Previewed',
    totalRows,
    importedCount: 0,
    updatedCount: 0,
    duplicateCount: 0,
    errorCount: 0,
    skippedCount: 0,
    createdAt: new Date().toISOString(),
    completedAt: null,
  };
  return savePricedItemBatch(batch);
};

export const runPricedItemImport = async (batchId, rows) => {
  const batch = getPricedItemBatch(batchId);
  if (!batch) return null;

  const allItems = [...getPricedItems()];
  let imported = 0, updated = 0, dups = 0, errors = 0, skipped = 0;

  // Track which items need to be written to Supabase
  const toUpsert = [];

  for (const row of rows) {
    if (row.status === 'error' || row.status === 'empty') { errors++; continue; }
    const action = row.rowAction || 'skip';

    if (action === 'skip') {
      if (row.isDuplicate) dups++; else skipped++;
      continue;
    }

    const m = row.mapped;
    const isUpdate = action === 'update' && row.duplicate;
    const itemId = isUpdate ? row.duplicate.id : uuidv4();
    const now = new Date().toISOString();

    const incoming = {
      itemName:       m.itemName      || '',
      itemCode:       m.itemCode      || '',
      sku:            m.sku           || m.itemCode || '',
      description:    m.description   || '',
      category:       m.category      || '',
      supplier:       m.supplier      || '',
      unitType:       m.unitType      || '',
      // Mirrored under both names: the DB column is `unit`, but this local
      // record is read straight back by the UI before any hydration happens.
      unit:           m.unitType      || m.unit || '',
      costPrice:      m.costPrice     ?? null,
      sellPrice:      m.sellPrice     ?? null,
      fabricWidthMm:  m.fabricWidthMm ?? null,
      labourCost:     m.labourCost    ?? null,
      marginPercent:  m.marginPercent ?? null,
      markupPercent:  m.markupPercent ?? null,
      gstApplicable:  m.gstApplicable !== false,
      taxRate:        m.taxRate       ?? 10,
      notes:          m.notes         || '',
      tags:           m.tags          || '',
    };

    // On an UPDATE, a column the new sheet does not carry must not erase what
    // is already on the item. A price-list refresh is usually a few columns —
    // name and cost — and writing every other field back as blank silently
    // destroys the rest of the record.
    //
    // Roll width was the sharp edge: there is no import column for it at all,
    // so `fabricWidthMm` was always undefined and every updated fabric lost
    // its width. Every fabric in the library has one, the curtain calculator
    // needs it to choose cut-drops vs railroaded, and nothing about the import
    // would have said a word.
    //
    // The trade: an update can no longer blank a field by leaving it empty.
    // Clearing one is a deliberate act and belongs in the item editor, not in
    // a side effect of re-importing a price sheet.
    const supplied = Object.fromEntries(
      Object.entries(incoming).filter(([, v]) => v !== undefined && v !== null && v !== ''),
    );

    const item = {
      ...(isUpdate ? { ...row.duplicate, ...supplied } : incoming),
      id: itemId,
      isActive:       true,
      source:         'Quotient Priced Items CSV Import',
      importBatchId:  batchId,
      createdAt:      isUpdate ? (row.duplicate.createdAt || now) : now,
      updatedAt:      now,
    };

    if (isUpdate) {
      const idx = allItems.findIndex(p => p.id === itemId);
      if (idx >= 0) allItems[idx] = item;
      updated++;
    } else {
      allItems.push(item);
      imported++;
    }

    toUpsert.push(item);
  }

  // 1. Save to localStorage immediately so UI updates right away
  set('lusso_priced_items', allItems);
  window.dispatchEvent(new CustomEvent('lusso:data-changed'));

  // 2. Write directly to Supabase in batches — no manual Push needed
  let supabaseInserted = 0;
  let supabaseErrors   = [];
  if (supabase && toUpsert.length > 0) {
    const { inserted, errors: sbErrors } = await batchUpsertPricedItems(toUpsert);
    supabaseInserted = inserted;
    supabaseErrors   = sbErrors;
    if (sbErrors.length) {
      console.warn('[import] Priced items Supabase write errors:', sbErrors);
    } else {
      console.info(`[import] ✓ ${supabaseInserted} priced items saved to Supabase`);
    }
  }

  const updatedBatch = {
    ...batch,
    status: errors > 0 ? 'Completed with errors' : 'Completed',
    importedCount: imported,
    updatedCount: updated,
    duplicateCount: dups,
    errorCount: errors,
    skippedCount: skipped,
    supabaseInserted,
    supabaseErrors,
    completedAt: new Date().toISOString(),
  };
  savePricedItemBatch(updatedBatch);
  return updatedBatch;
};

// ─── Contact Import Batches ───────────────────────────────────────────────────

export const getImportBatches = () => get('lusso_import_batches') || [];
export const getImportBatch   = (id) => getImportBatches().find(b => b.id === id);

export const saveImportBatch = (batch) => {
  const batches = getImportBatches();
  const idx = batches.findIndex(b => b.id === batch.id);
  if (idx >= 0) batches[idx] = batch; else batches.unshift(batch);
  set('lusso_import_batches', batches);
  db.saveContactBatch(batch);
  return batch;
};

export const createImportBatch = (fileName, totalRows) => {
  const batch = {
    id: uuidv4(),
    fileName,
    uploadedBy: 'Admin',
    source: 'Quotient CSV Import',
    status: 'Previewed',
    totalRows,
    importedCount: 0,
    updatedCount: 0,
    duplicateCount: 0,
    errorCount: 0,
    skippedCount: 0,
    createdAt: new Date().toISOString(),
    completedAt: null,
  };
  return saveImportBatch(batch);
};

// ─── Quotient quote-history import ─────────────────────────────────────────────
// Executes a plan built by buildQuotientImportPlan (src/lib/quotientQuotes.js):
// creates missing customers, writes historical quotes with computed totals,
// and bulk-syncs both to Supabase in chunks. Safe to re-run — the plan builder
// already skipped quote numbers that exist.
// ─── Google review requests ────────────────────────────────────────────────────
// One record per ask, so nobody gets double-asked and conversion is visible.
export const GOOGLE_REVIEW_URL = 'https://search.google.com/local/writereview?placeid=ChIJscqHCScFkWsRDQvVRjxuzao';

export const buildReviewMessage = (customerFirstName, senderName) =>
  `Hi ${customerFirstName || 'there'}, it's ${senderName || 'the team'} from Lusso. ` +
  `We hope you're loving your new window furnishings! If you have 30 seconds, ` +
  `a Google review would mean the world to our family business: ${GOOGLE_REVIEW_URL}`;

export const getReviewRequests = () => (get('lusso_review_requests') || []).filter(r => !r.deletedAt);
export const getReviewRequestByJob = (jobId) => getReviewRequests().find(r => r.jobId === jobId);

export const saveReviewRequest = (req) => {
  const list = get('lusso_review_requests') || [];
  const idx = list.findIndex(r => r.id === req.id);
  const now = new Date().toISOString();
  const record = { ...req, updatedAt: now, createdAt: req.createdAt || now };
  if (idx >= 0) list[idx] = record; else list.unshift(record);
  set('lusso_review_requests', list);
  db.saveReviewRequest(record);
  return record;
};

export const runQuotientQuoteImport = async (plan, onProgress = () => {}) => {
  const batch = saveImportBatch({
    id: uuidv4(),
    fileName: plan.fileName || 'Quotient quote history',
    uploadedBy: 'Admin',
    source: 'Quotient Quotes CSV Import',
    status: 'Importing',
    totalRows: plan.quotes.length,
    importedCount: 0, updatedCount: 0, duplicateCount: plan.stats.skippedExisting,
    errorCount: 0, skippedCount: 0,
    createdAt: new Date().toISOString(),
    completedAt: null,
  });

  // Enrich quotes with persisted totals, mirroring saveQuote().
  const enriched = plan.quotes.map(q => {
    const { subtotal, gst, total } = computeQuoteTotals(
      q.lineItems, q.depositType, q.depositValue, q.gstRate, q.includesGST, q.selectedLineItemIds
    );
    const totalCost = q.lineItems.reduce((s, li) => s + (Number(li.unitCostPrice) || 0) * (Number(li.quantity) || 1), 0);
    return { ...q, totalSell: subtotal, gstAmount: gst, grandTotal: total, totalCost };
  });

  const prevCustomers = getCustomers();
  const prevQuotes    = getQuotes();
  const prevJobs      = getJobs();
  // Only the records that are genuinely new get appended AND pushed to the
  // cloud — see appendNew for why a "new" id can already be stored locally.
  const newCusts = appendNew(prevCustomers, plan.newCustomers.map(c => ({
    ...c, createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(),
  })), 'customers');
  const newQuotes = appendNew(prevQuotes, enriched, 'quotes');
  // One project (job) per imported quote so it shows on the Projects list.
  const newJobs = appendNew(prevJobs, plan.jobs || [], 'jobs');

  const customers = [...prevCustomers, ...newCusts];
  const quotes    = [...prevQuotes, ...newQuotes];
  const jobs      = [...prevJobs, ...newJobs];
  // Write-through. localStorage is best-effort (lsSet never throws): the data is
  // also mirrored to the durable IndexedDB backup and synced to the cloud below,
  // so a full device doesn't lose the import — the global "storage full" toast
  // warns the user. (The old quota "rollback" here was dead code, and aborting
  // would have stranded data already written to IndexedDB + the cloud.)
  set('lusso_customers', customers);
  set('lusso_jobs', jobs);
  set('lusso_quotes', quotes);

  // Cloud sync (chunked). Customers first, then jobs, so quote FKs resolve.
  onProgress('customers', 0, newCusts.length);
  const cRes = await db.bulkSaveCustomers(newCusts, (done, tot) => onProgress('customers', done, tot));
  onProgress('jobs', 0, newJobs.length);
  const jRes = await db.bulkSaveJobs(newJobs, (done, tot) => onProgress('jobs', done, tot));
  onProgress('quotes', 0, newQuotes.length);
  const qRes = await db.bulkSaveQuotes(newQuotes, (done, tot) => onProgress('quotes', done, tot));

  const errors = (cRes?.failed || 0) + (jRes?.failed || 0) + (qRes?.failed || 0);
  saveImportBatch({
    ...batch,
    status: 'Completed',
    importedCount: newQuotes.length,
    errorCount: errors,
    completedAt: new Date().toISOString(),
  });
  // Report what was actually added, not what was planned — they differ when a
  // planned id turned out to be stored already (see appendNew).
  return { imported: newQuotes.length, customersCreated: newCusts.length, skipped: plan.stats.skippedExisting, errors };
};

/**
 * Append only the records whose id we don't already hold.
 *
 * The quote importer plans "new" customer ids DETERMINISTICALLY from the name or
 * email (`qnt-cust-jane-smith`), and matches existing customers by exact name or
 * email. So a customer whose stored name or email has since changed fails the
 * match but still generates the same id — and a plain [...prev, ...incoming]
 * then put a SECOND row with that id into localStorage. Supabase's primary key
 * collapsed the pair on the way up, so the duplicate only ever existed locally,
 * where it rendered the customer twice and tripped React's duplicate-key
 * warning. Quote and job ids are planned the same way and had the same hole;
 * jobs already filtered for it, and this is that filter, shared.
 *
 * Existing records win: anything already stored is the fuller, progressed copy,
 * and an import that believes it is creating a record must never overwrite one.
 *
 * Returns just the records safe to add, so the caller appends and cloud-syncs
 * the same set.
 */
const appendNew = (prev, incoming, label) => {
  const have = new Set(prev.map(r => r.id));
  const fresh = (incoming || []).filter(r => !have.has(r.id));
  const skipped = (incoming || []).length - fresh.length;
  if (skipped > 0) {
    console.warn(`[import] ${label}: ${skipped} planned record(s) already exist by id — kept the stored copy, not appended`);
  }
  return fresh;
};

/**
 * Decide what an imported row is allowed to change about a customer.
 *
 * This is the whole safety story of a contacts import, so it lives on its own
 * where it can be read and tested.
 *
 * It used to be written inline as `phone: m.phone || ''` for every field, which
 * blanked everything the sheet did not carry. No export carries every column —
 * Quotient's contacts export has no Mobile, Notes or Tags column at all — so an
 * update erased data the sheet never claimed to know about. The rule now:
 *
 *   • an empty cell is not a value, it is silence, and silence changes nothing
 *   • `fillOnly` may only write where we hold nothing, so it cannot overwrite a
 *     good local number with a worse one from the sheet (Quotient exports the
 *     FIRST phone and address only) and cannot erase anything at all
 *
 * @param existing  the stored customer, or null/undefined for a new record
 * @param incoming  field → value from the sheet ('' or null meaning "absent")
 * @returns the merged field set — no id, no timestamps, callers add those
 */
export function mergeContactFields(existing, incoming, { fillOnly = false } = {}) {
  // A new record still wants the full shape, so absent fields read as '' rather
  // than undefined and the row is well formed either way.
  const blank = Object.fromEntries(Object.keys(incoming).map(k => [k, '']));
  const base = existing || blank;
  const out = { ...base };
  for (const [k, v] of Object.entries(incoming)) {
    const val = String(v ?? '').trim();
    if (!val) continue;
    if (fillOnly && String(base[k] ?? '').trim()) continue;
    out[k] = val;
  }
  return out;
}

export const runContactImport = async (batchId, rows) => {
  const batch = getImportBatch(batchId);
  if (!batch) return null;

  const allCustomers = [...getCustomers()];
  let imported = 0, updated = 0, dups = 0, errors = 0, skipped = 0, unchanged = 0;

  // Track which customers need to be written to Supabase
  const toUpsert = [];

  for (const row of rows) {
    if (row.status === 'error' || row.status === 'empty') { errors++; continue; }
    const action = row.rowAction || 'skip';

    if (action === 'skip') {
      if (row.isDuplicate) dups++; else skipped++;
      continue;
    }

    const m = row.mapped;
    const isUpdate = (action === 'update' || action === 'fill') && row.duplicate;
    const fillOnly = action === 'fill';
    const customerId = isUpdate ? row.duplicate.id : uuidv4();

    const addrLine = [m.address, [m.suburb, m.state, m.postcode].filter(Boolean).join(' '), m.country].filter(Boolean).join(', ');

    const incoming = {
      name: m.name, businessName: m.businessName, firstName: m.firstName, lastName: m.lastName,
      email: m.email, phone: m.phone, mobile: m.mobile,
      address: addrLine, billingAddress: addrLine,
      suburb: m.suburb, state: m.state, postcode: m.postcode, country: m.country,
      notes: m.notes, tags: m.tags,
    };

    const base = isUpdate ? row.duplicate : null;
    const merged = mergeContactFields(base, incoming, { fillOnly });

    const customer = {
      ...merged,
      id: customerId,
      // Don't relabel where an existing customer originally came from, and
      // don't move them off the batch that first created them.
      source: base.source || 'Quotient CSV Import',
      importBatchId: base.importBatchId || batchId,
      preferredContact: base.preferredContact
        || (merged.email ? 'Email' : merged.phone || merged.mobile ? 'Phone' : 'Email'),
      createdAt: isUpdate ? (row.duplicate.createdAt || new Date().toISOString()) : new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };

    if (isUpdate) {
      // Most rows in a re-import are identical to what's stored. Writing them
      // anyway would push ~2,000 no-op upserts at Supabase and bump every
      // updatedAt, which is what hydration sorts on — so a run that changed
      // nothing would still look like every customer had just been edited.
      const changed = Object.keys(incoming).some(
        k => String(customer[k] ?? '').trim() !== String(row.duplicate[k] ?? '').trim()
      );
      if (!changed) { unchanged++; continue; }
      const idx = allCustomers.findIndex(c => c.id === customerId);
      if (idx >= 0) allCustomers[idx] = customer;
      updated++;
    } else {
      allCustomers.push(customer);
      imported++;
    }

    toUpsert.push(customer);
  }

  // 1. Save to localStorage immediately so UI updates right away
  set('lusso_customers', allCustomers);
  window.dispatchEvent(new CustomEvent('lusso:data-changed'));

  // 2. Write directly to Supabase in batches — no manual Push needed
  let supabaseInserted = 0;
  let supabaseErrors   = [];
  if (supabase && toUpsert.length > 0) {
    const { inserted, errors: sbErrors } = await batchUpsertCustomers(toUpsert);
    supabaseInserted = inserted;
    supabaseErrors   = sbErrors;
    if (sbErrors.length) {
      console.warn('[import] Supabase write errors:', sbErrors);
    } else {
      console.info(`[import] ✓ ${supabaseInserted} customers saved to Supabase`);
    }
  }

  const updatedBatch = {
    ...batch,
    status: errors > 0 ? 'Completed with errors' : 'Completed',
    importedCount: imported,
    updatedCount: updated,
    unchangedCount: unchanged,
    duplicateCount: dups,
    errorCount: errors,
    skippedCount: skipped,
    supabaseInserted,
    supabaseErrors,
    completedAt: new Date().toISOString(),
  };
  saveImportBatch(updatedBatch);
  return updatedBatch;
};

// ─── Employees ────────────────────────────────────────────────────────────────

export const EMPLOYEE_ROLES        = ['Admin', 'Manager', 'Office Staff', 'Salesperson', 'Measurer', 'Installer'];
export const EMPLOYMENT_TYPES      = ['Full-time', 'Part-time', 'Casual', 'Contractor'];
export const EMPLOYEE_DEPARTMENTS  = ['Admin', 'Management', 'Sales', 'Office', 'Measuring', 'Installations'];

export const EMPLOYEE_ROLE_COLORS = {
  'Admin':        'bg-red-100 text-red-700',
  'Manager':      'bg-purple-100 text-purple-700',
  'Office Staff': 'bg-blue-100 text-blue-700',
  'Salesperson':  'bg-green-100 text-green-700',
  'Measurer':     'bg-amber-100 text-amber-700',
  'Installer':    'bg-teal-100 text-teal-700',
};

const SEED_EMPLOYEES = [
  {
    id: 'emp-1',
    firstName: 'Sarah', lastName: 'Mitchell', fullName: 'Sarah Mitchell',
    email: 'sarah@lusso.com.au', phone: '0412 345 678',
    jobTitle: 'Sales Manager', role: 'Manager', department: 'Sales',
    employmentType: 'Full-time', startDate: '2022-03-01', endDate: null,
    isActive: true,
    emergencyContactName: 'John Mitchell', emergencyContactPhone: '0413 111 222',
    notes: '',
    createdAt: '2022-03-01T00:00:00.000Z', updatedAt: '2025-01-01T00:00:00.000Z',
  },
  {
    id: 'emp-2',
    firstName: 'James', lastName: 'Chen', fullName: 'James Chen',
    email: 'james@lusso.com.au', phone: '0423 456 789',
    jobTitle: 'Senior Measurer', role: 'Measurer', department: 'Measuring',
    employmentType: 'Full-time', startDate: '2023-06-15', endDate: null,
    isActive: true,
    emergencyContactName: '', emergencyContactPhone: '',
    notes: '',
    createdAt: '2023-06-15T00:00:00.000Z', updatedAt: '2025-01-01T00:00:00.000Z',
  },
  {
    id: 'emp-3',
    firstName: 'Emma', lastName: 'Walsh', fullName: 'Emma Walsh',
    email: 'emma@lusso.com.au', phone: '0434 567 890',
    jobTitle: 'Office Coordinator', role: 'Office Staff', department: 'Office',
    employmentType: 'Part-time', startDate: '2024-01-10', endDate: null,
    isActive: true,
    emergencyContactName: '', emergencyContactPhone: '',
    notes: '',
    createdAt: '2024-01-10T00:00:00.000Z', updatedAt: '2025-01-01T00:00:00.000Z',
  },
];

export const getEmployees    = () => (get('lusso_employees') || []).filter(e => !e.deletedAt);
export const getEmployee     = (id) => (get('lusso_employees') || []).find(e => e.id === id);
export const getActiveEmployees = () => getEmployees().filter(e => e.isActive);

export const saveEmployee = (emp) => {
  const list = get('lusso_employees') || [];
  const now  = new Date().toISOString();
  const idx  = list.findIndex(e => e.id === emp.id);
  const record = { ...emp, updatedAt: now };
  if (idx >= 0) { list[idx] = record; } else { list.push({ ...record, createdAt: now }); }
  set('lusso_employees', list);
  db.saveEmployee(record);
  return record;
};

export const toggleEmployeeActive = (id) => {
  const list = get('lusso_employees') || [];
  const idx  = list.findIndex(e => e.id === id);
  if (idx < 0) return;
  list[idx] = { ...list[idx], isActive: !list[idx].isActive, updatedAt: new Date().toISOString() };
  set('lusso_employees', list);
  db.saveEmployee(list[idx]);
};

// ─── Notes & to-dos ───────────────────────────────────────────────────────────
//
// One record type, two states. A note is something worth remembering — "client
// wants the tablecloth measured to match the roman blind fabric". Give that same
// record a due date and it becomes a to-do that Today chases. Nothing is
// re-created on the way across, so the original wording, author and photos
// survive the promotion; re-typing a note as a "task" is exactly the friction
// that keeps people writing on the back of a measure sheet instead.
//
// Storage is the `tasks` table, which has existed since the first schema but
// had no UI and no writer. Its CHECK constraints only ever allowed the
// lowercase vocabulary below — the app used to speak 'To Do'/'Medium', so the
// first task anyone created would have been rejected on push and stranded in
// one browser. The DB's vocabulary wins; legacy values are mapped on read.

export const TASK_STATUSES = ['pending', 'in_progress', 'completed', 'cancelled'];
export const TASK_PRIORITIES = ['low', 'normal', 'high', 'urgent'];

export const TASK_STATUS_LABELS = {
  pending:     'Open',
  in_progress: 'In progress',
  completed:   'Done',
  cancelled:   'Cancelled',
};

export const TASK_PRIORITY_LABELS = {
  low: 'Low', normal: 'Normal', high: 'High', urgent: 'Urgent',
};

export const TASK_STATUS_COLORS = {
  pending:     'bg-slate-100 text-slate-600',
  in_progress: 'bg-blue-100 text-blue-700',
  completed:   'bg-green-100 text-green-700',
  cancelled:   'bg-red-100 text-red-600',
};

export const TASK_PRIORITY_COLORS = {
  low:    'bg-slate-100 text-slate-500',
  normal: 'bg-slate-100 text-slate-500',
  high:   'bg-orange-100 text-orange-600',
  urgent: 'bg-red-100 text-red-600',
};

// Anything written before the vocabularies were unified. Read-side only: a
// normalised record is written back the first time it's touched.
const LEGACY_STATUS = {
  'To Do': 'pending', 'Waiting': 'pending', 'In Progress': 'in_progress',
  'Completed': 'completed', 'Done': 'completed', 'Cancelled': 'cancelled',
};
const LEGACY_PRIORITY = { Low: 'low', Medium: 'normal', High: 'high', Urgent: 'urgent' };

const normalizeTask = (t) => {
  if (!t) return t;
  const status   = LEGACY_STATUS[t.status] || (TASK_STATUSES.includes(t.status) ? t.status : 'pending');
  const priority = LEGACY_PRIORITY[t.priority] || (TASK_PRIORITIES.includes(t.priority) ? t.priority : 'normal');
  return {
    ...t,
    status,
    priority,
    // A record with a due date is a to-do whatever it was stored as — the date
    // is what makes Today chase it, so the two can never disagree.
    kind:        t.dueDate ? 'todo' : (t.kind === 'todo' ? 'todo' : 'note'),
    photoPaths:  Array.isArray(t.photoPaths) ? t.photoPaths : [],
    description: t.description || '',
    title:       t.title || '',
  };
};

/** First line, trimmed to something a push notification can quote. */
const summarise = (text) => {
  const line = String(text || '').trim().split('\n')[0].trim();
  return line.length > 140 ? `${line.slice(0, 137)}…` : (line || 'Note');
};

const SEED_TASKS = [
  {
    id: 'task-1',
    kind: 'todo',
    title: 'Follow up on pending quote',
    description: 'Quote has been sitting for 2 weeks — check in with customer.',
    customerId: null, jobId: null, quoteId: null,
    assignedTo: null, authorName: 'Demo',
    dueDate: '2026-05-20', priority: 'high', status: 'pending',
    photoPaths: [], completedAt: null,
    createdAt: '2026-05-01T00:00:00.000Z', updatedAt: '2026-05-01T00:00:00.000Z',
  },
  {
    id: 'task-2',
    kind: 'note',
    title: 'Client asked about matching table linen',
    description: 'Client asked about matching table linen to the roman blind fabric — measure next visit.',
    customerId: null, jobId: null, quoteId: null,
    assignedTo: null, authorName: 'Demo',
    dueDate: null, priority: 'normal', status: 'pending',
    photoPaths: [], completedAt: null,
    createdAt: '2026-05-01T00:00:00.000Z', updatedAt: '2026-05-01T00:00:00.000Z',
  },
];

export const getTasks           = () => (get('lusso_tasks') || []).filter(t => !t.deletedAt).map(normalizeTask);
export const getTask            = (id) => { const t = (get('lusso_tasks') || []).find(x => x.id === id); return t ? normalizeTask(t) : undefined; };
export const getTasksByEmployee = (empId) => getTasks().filter(t => t.assignedTo === empId || t.assignedEmployeeId === empId);
export const getTasksByJob      = (jobId) => getTasks().filter(t => t.jobId === jobId);
export const getTasksByCustomer = (cId) => getTasks().filter(t => t.customerId === cId);

export const isTaskOpen = (t) => !t.completedAt && !['completed', 'cancelled'].includes(t.status);

/** Newest first — a feed is read from the top, unlike a chat. */
const byNewest = (a, b) => String(b.createdAt || '').localeCompare(String(a.createdAt || ''));

/**
 * The feed for one record, or (with no filter) every note in the business.
 * `jobId` alone deliberately does NOT pull in the customer's other notes: a
 * note left on the customer belongs to them across every job they ever have.
 */
export const getNotes = ({ jobId = null, customerId = null, quoteId = null, measureSheetId = null } = {}) => {
  const all = getTasks();
  const scoped = (jobId || customerId || quoteId || measureSheetId)
    ? all.filter(t =>
        (jobId && t.jobId === jobId) ||
        (customerId && t.customerId === customerId) ||
        (quoteId && t.quoteId === quoteId) ||
        (measureSheetId && t.measureSheetId === measureSheetId))
    : all;
  return scoped.sort(byNewest);
};

export const getNotesByMeasureSheet = (sheetId) => getNotes({ measureSheetId: sheetId });

export const saveTask = (task) => {
  const list = get('lusso_tasks') || [];
  const now  = new Date().toISOString();
  const idx  = list.findIndex(t => t.id === task.id);
  const record = normalizeTask({ ...task, updatedAt: now });
  if (idx >= 0) { list[idx] = record; } else { list.push({ ...record, createdAt: record.createdAt || now }); }
  set('lusso_tasks', list);
  db.saveTask(idx >= 0 ? record : { ...record, createdAt: record.createdAt || now });
  return record;
};

/**
 * Capture one thing. Text is the only required part — everything else is a
 * choice the person on site can skip, which is the whole point: a note that
 * takes three taps to file doesn't get filed.
 */
export const addNote = ({
  text,
  jobId = null, customerId = null, quoteId = null, measureSheetId = null,
  dueDate = null, kind = 'note', priority = 'normal',
  assignedTo = null, authorName = '',
  photoPaths = [],
  id = null,
} = {}) => {
  const body = String(text || '').trim();
  if (!body) return null;
  const now = new Date().toISOString();
  return saveTask({
    id: id || uuidv4(),
    kind: dueDate || kind === 'todo' ? 'todo' : 'note',
    title: summarise(body),
    description: body,
    jobId, customerId, quoteId, measureSheetId,
    assignedTo: assignedTo || null,
    authorName: authorName || '',
    dueDate: dueDate || null,
    priority: TASK_PRIORITIES.includes(priority) ? priority : 'normal',
    status: 'pending',
    photoPaths,
    completedAt: null,
    createdAt: now,
  });
};

/** Edit the text of an existing note, keeping its summary in step. */
export const updateNoteText = (id, text) => {
  const t = getTask(id);
  if (!t) return null;
  const body = String(text || '').trim();
  if (!body) return t;
  return saveTask({ ...t, title: summarise(body), description: body });
};

/** A date promotes a note to a to-do; clearing the date keeps an existing to-do. */
export const setNoteDueDate = (id, dueDate) => {
  const t = getTask(id);
  if (!t) return null;
  return saveTask({ ...t, dueDate: dueDate || null, kind: dueDate || t.kind === 'todo' ? 'todo' : 'note' });
};

export const setNotePhotos = (id, photoPaths) => {
  const t = getTask(id);
  if (!t) return null;
  return saveTask({ ...t, photoPaths: photoPaths || [] });
};

/**
 * Attach every note captured on a measure sheet to the job and customer the
 * sheet just produced.
 *
 * On site a sheet often has neither yet — the customer is created on submit and
 * the job right after — so a note written while measuring can only be anchored
 * to the sheet. This is the moment those anchors become real links, which is
 * what puts an on-site note on the job's Notes tab without anyone re-typing it.
 * Returns the notes it updated.
 */
export const linkNotesToJob = (measureSheetId, { jobId = null, customerId = null } = {}) => {
  if (!measureSheetId || (!jobId && !customerId)) return [];
  return getNotes({ measureSheetId })
    .filter(n => (jobId && n.jobId !== jobId) || (customerId && n.customerId !== customerId))
    .map(n => saveTask({
      ...n,
      jobId:      jobId      || n.jobId      || null,
      customerId: customerId || n.customerId || null,
    }));
};

export const deleteTask = (id) => {
  const list = get('lusso_tasks') || [];
  const idx  = list.findIndex(t => t.id === id);
  if (idx < 0) return;
  const now = new Date().toISOString();
  list[idx] = { ...list[idx], deletedAt: now, updatedAt: now };
  set('lusso_tasks', list);
  db.saveTask(list[idx]);
};

/** Tick / untick. Untick clears completedAt too, or the due sweep stays silent. */
export const setTaskDone = (id, done = true) => {
  const t = getTask(id);
  if (!t) return null;
  const now = new Date().toISOString();
  return saveTask({
    ...t,
    status:      done ? 'completed' : 'pending',
    completedAt: done ? now : null,
  });
};

export const completeTask = (id) => setTaskDone(id, true);
