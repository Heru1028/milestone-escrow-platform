import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Role } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { CreateContractDto } from './contracts.dto';

@Injectable()
export class ContractsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly configService: ConfigService,
  ) {}

  async create(clientId: string, dto: CreateContractDto) {
    const freelancer = await this.prisma.user.findUnique({
      where: { id: dto.freelancerId },
    });
    if (!freelancer || freelancer.role !== Role.FREELANCER) {
      throw new BadRequestException('Target freelancer user not found');
    }

    const defaultFeeBps = Number(
      this.configService.get<string>('PLATFORM_FEE_BPS', '1000'),
    );

    return this.prisma.contract.create({
      data: {
        title: dto.title.trim(),
        description: dto.description.trim(),
        clientId,
        freelancerId: dto.freelancerId,
        platformFeeBps: dto.platformFeeBps ?? defaultFeeBps,
        milestones: dto.milestones?.length
          ? {
              create: dto.milestones.map((m) => ({
                title: m.title.trim(),
                description: m.description.trim(),
                amountCents: m.amountCents,
                dueDate: new Date(m.dueDate),
              })),
            }
          : undefined,
      },
      include: {
        client: { select: { id: true, fullName: true, email: true, role: true } },
        freelancer: {
          select: {
            id: true,
            fullName: true,
            email: true,
            role: true,
            stripeAccountId: true,
          },
        },
        milestones: {
          orderBy: { createdAt: 'asc' },
          include: { paymentRecords: { orderBy: { createdAt: 'desc' } } },
        },
      },
    });
  }

  async findAllForUser(user: { userId: string; role: Role }) {
    const where =
      user.role === Role.ADMIN
        ? {}
        : user.role === Role.CLIENT
          ? { clientId: user.userId }
          : { freelancerId: user.userId };

    return this.prisma.contract.findMany({
      where,
      orderBy: { createdAt: 'desc' },
      include: {
        client: { select: { id: true, fullName: true, email: true, role: true } },
        freelancer: {
          select: {
            id: true,
            fullName: true,
            email: true,
            role: true,
            stripeAccountId: true,
          },
        },
        milestones: {
          orderBy: { createdAt: 'asc' },
          include: {
            paymentRecords: { orderBy: { createdAt: 'desc' } },
          },
        },
      },
    });
  }

  async findOneForUser(id: string, user: { userId: string; role: Role }) {
    const contract = await this.prisma.contract.findUnique({
      where: { id },
      include: {
        client: { select: { id: true, fullName: true, email: true, role: true } },
        freelancer: {
          select: {
            id: true,
            fullName: true,
            email: true,
            role: true,
            stripeAccountId: true,
          },
        },
        milestones: {
          orderBy: { createdAt: 'asc' },
          include: {
            paymentRecords: { orderBy: { createdAt: 'desc' } },
          },
        },
      },
    });

    if (!contract) {
      throw new NotFoundException('Contract not found');
    }

    if (
      user.role !== Role.ADMIN &&
      contract.clientId !== user.userId &&
      contract.freelancerId !== user.userId
    ) {
      throw new ForbiddenException('You do not have access to this contract');
    }

    return contract;
  }
}
