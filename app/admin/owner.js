import { redirect } from 'next/navigation';
import { staffOnly } from './guard';
export async function ownerOnly() { const w = await staffOnly(); if (w.profile.role !== 'owner') redirect('/admin'); return w; }
