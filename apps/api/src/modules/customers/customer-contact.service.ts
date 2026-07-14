import { Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../../common/services/prisma.service';

@Injectable()
export class CustomerContactService {
  constructor(private prisma: PrismaService) {}

  async linkContact(customerId: string, contactId: string, orgId: string): Promise<void> {
    const customer = await this.prisma.customer.findFirst({
      where: { id: customerId, organizationId: orgId, isActive: true },
    });
    if (!customer) {
      throw new NotFoundException('Customer not found');
    }

    const contact = await this.prisma.chatwootContact.findFirst({
      where: { id: contactId, organizationId: orgId },
    });
    if (!contact) {
      throw new NotFoundException('Contact not found');
    }

    await this.prisma.chatwootContact.update({
      where: { id: contactId },
      data: { customerId },
    });
  }

  async unlinkContact(contactId: string, orgId: string): Promise<void> {
    const contact = await this.prisma.chatwootContact.findFirst({
      where: { id: contactId, organizationId: orgId },
    });
    if (!contact) {
      throw new NotFoundException('Contact not found');
    }

    await this.prisma.chatwootContact.update({
      where: { id: contactId },
      data: { customerId: null },
    });
  }

  async findContactsByCustomer(customerId: string, orgId: string) {
    const customer = await this.prisma.customer.findFirst({
      where: { id: customerId, organizationId: orgId, isActive: true },
    });
    if (!customer) {
      throw new NotFoundException('Customer not found');
    }

    return this.prisma.chatwootContact.findMany({
      where: { customerId, organizationId: orgId },
      select: {
        id: true,
        name: true,
        email: true,
        phoneNumber: true,
        chatwootContactId: true,
        chatwootInboxId: true,
        createdAt: true,
      },
    });
  }
}
