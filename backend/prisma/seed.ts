// Idempotent: safe to run on every deploy. Creates departments and the first Super Admin.
import { prisma } from '../src/utils/prisma.js';
import { hashPassword, temporaryPassword } from '../src/utils/crypto.js';

const DEPARTMENTS = [
  'Media', 'Choir', 'Protocol', 'Ushering', 'Youth', "Children's Ministry",
  "Men's Ministry", "Women's Ministry", 'Evangelism', 'Technical', 'Finance',
];

async function main() {
  await prisma.counter.upsert({ where: { name: 'member_id' }, create: { name: 'member_id' }, update: {} });
  await prisma.setting.upsert({
    where: { id: 1 },
    create: { id: 1, churchName: process.env.SEED_CHURCH_NAME || 'My Church' },
    update: {},
  });
  if ((await prisma.department.count()) === 0) {
    await prisma.department.createMany({ data: DEPARTMENTS.map((name) => ({ name })) });
    console.log(`Created ${DEPARTMENTS.length} departments.`);
  }

  if (await prisma.user.count({ where: { role: 'SUPER_ADMIN' } })) {
    console.log('A Super Admin already exists; no account created.');
    return;
  }
  const email = (process.env.SEED_ADMIN_EMAIL || 'admin@example.org').toLowerCase();
  const password = process.env.SEED_ADMIN_PASSWORD || temporaryPassword();
  await prisma.user.create({
    data: { name: 'Super Admin', email, role: 'SUPER_ADMIN', passwordHash: await hashPassword(password), mustChangePassword: true },
  });
  console.log(`\nSuper Admin created: ${email}`);
  console.log(process.env.SEED_ADMIN_PASSWORD ? 'Password: the value of SEED_ADMIN_PASSWORD' : `Temporary password: ${password}`);
  console.log('You will be asked to change it at first sign-in.\n');
}

main()
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
