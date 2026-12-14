import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { PrismaService } from 'src/prisma/prisma.service';
import { CreateTaskDto } from './dto/create-task.dto';
import { UpdateTaskDto } from './dto/update-task.dto';
import { TaskStatus } from 'src/generated/prisma/enums';
import { MoveTaskDto } from './dto/move-task.dto';
import { ActivityService } from 'src/activity/activity.service';
import {
  ActivityActions,
  ActivityEntityType,
} from 'src/activity/activityActions';

@Injectable()
export class TasksService {
  constructor(
    private readonly prismaService: PrismaService,
    private readonly activityService: ActivityService,
  ) {}

  getTaskTitle(title: string) {
    return title.trim();
  }

  private async getProjectOrThrow(organizationId: string, projectId: string) {
    const project = await this.prismaService.project.findFirst({
      where: {
        id: projectId,
        organizationId,
      },
      select: {
        id: true,
      },
    });
    if (!project) {
      throw new NotFoundException('Project not found');
    }
    return project;
  }
  private async getTaskOrThrow(
    organizationId: string,
    projectId: string,
    taskId: string,
  ) {
    const task = await this.prismaService.task.findFirst({
      where: {
        id: taskId,
        projectId,
        project: {
          organizationId,
        },
      },
    });
    if (!task) {
      throw new NotFoundException('Task not found');
    }
    return task;
  }
  private async ensureAssigneeIsOrganizationMember(
    organizationId: string,
    assigneeId: string,
  ) {
    const membership = await this.prismaService.organizationMember.findUnique({
      where: {
        userId_organizationId: {
          userId: assigneeId,
          organizationId,
        },
      },
      select: {
        id: true,
      },
    });
    if (!membership)
      throw new NotFoundException(
        'Assignee is not a member of this organization',
      );
  }
  private async ensureLabelsBelongToOrganization(
    organizationId: string,
    labelIds: string[],
  ) {
    if (!labelIds.length) return;
    const count = await this.prismaService.taskLabel.count({
      where: {
        id: {
          in: labelIds,
        },
        organizationId,
      },
    });

    if (count !== labelIds.length) {
      throw new BadRequestException(
        'One or more labels do not belong to this organization',
      );
    }
  }

  async getAllTasks(organizationId: string, projectId: string) {
    await this.getProjectOrThrow(organizationId, projectId);

    return this.prismaService.task.findMany({
      where: {
        projectId,
      },
      orderBy: [
        {
          status: 'asc',
        },
        {
          position: 'asc',
        },
      ],
      include: {
        assignee: {
          select: {
            id: true,
            name: true,
            email: true,
          },
        },
        labels: {
          include: {
            label: true,
          },
        },
      },
    });
  }
  async getOneTask(organizationId: string, projectId: string, taskId: string) {
    const task = await this.prismaService.task.findFirst({
      where: {
        id: taskId,
        projectId,
        project: {
          organizationId,
        },
      },
      include: {
        assignee: {
          select: {
            id: true,
            name: true,
            email: true,
          },
        },
        labels: {
          include: {
            label: true,
          },
        },
      },
    });
    if (!task) throw new NotFoundException('Task not found');
    return task;
  }

  async addNewTask(
    userId: string,
    organizationId: string,
    projectId: string,
    dto: CreateTaskDto,
  ) {
    await this.getProjectOrThrow(organizationId, projectId);
    if (dto.assigneeId) {
      await this.ensureAssigneeIsOrganizationMember(
        organizationId,
        dto.assigneeId,
      );
    }
    const labelIds = [...new Set(dto.labelIds ?? [])];

    if (labelIds.length) {
      await this.ensureLabelsBelongToOrganization(organizationId, labelIds);
    }
    const lastTask = await this.prismaService.task.findFirst({
      where: {
        projectId,
        status: TaskStatus.TODO,
      },
      orderBy: {
        position: 'desc',
      },
      select: {
        position: true,
      },
    });
    const position = lastTask ? lastTask.position + 1 : 0;
    const task = await this.prismaService.task.create({
      data: {
        title: dto.title,
        projectId,
        assigneeId: dto.assigneeId,
        description: dto.description,
        position,
        priority: dto.priority,

        labels: {
          create: labelIds.map((labelId) => ({
            labelId,
          })),
        },
      },
      include: {
        labels: {
          include: {
            label: true,
          },
        },
      },
    });

    await this.activityService.create({
      organizationId,
      userId,
      action: ActivityActions.TASK_CREATED,
      entityType: ActivityEntityType.TASK,
      entityId: task.id,
      metadata: {
        title: task.title,
      },
    });
    return task;
  }

  async updateTask(
    organizationId: string,
    projectId: string,
    taskId: string,
    dto: UpdateTaskDto,
    userId?: string,
  ) {
    await this.getTaskOrThrow(organizationId, projectId, taskId);
    if (dto.assigneeId) {
      await this.ensureAssigneeIsOrganizationMember(
        organizationId,
        dto.assigneeId,
      );
    }
    const labelIds =
      dto.labelIds !== undefined ? [...new Set(dto.labelIds)] : undefined;
    if (labelIds !== undefined) {
      await this.ensureLabelsBelongToOrganization(organizationId, labelIds);
    }
    const updatedTask = await this.prismaService.task.update({
      where: {
        id: taskId,
      },
      data: {
        title: dto.title,
        description: dto.description,
        assigneeId: dto.assigneeId,
        priority: dto.priority,

        ...(labelIds !== undefined && {
          labels: {
            deleteMany: {},
            create: labelIds.map((labelId) => ({
              labelId,
            })),
          },
        }),
      },
      include: {
        labels: {
          include: {
            label: true,
          },
        },
      },
    });

    if (userId) {
      await this.activityService.create({
        organizationId,
        userId,
        action: ActivityActions.TASK_UPDATED,
        entityType: ActivityEntityType.TASK,
        entityId: taskId,
        metadata: {
          title: updatedTask.title,
        },
      });
    }

    return updatedTask;
  }

  async moveTask(
    organizationId: string,
    projectId: string,
    taskId: string,
    dto: MoveTaskDto,
    userId?: string,
  ) {
    const task = await this.getTaskOrThrow(organizationId, projectId, taskId);

    const oldStatus = task.status;
    const oldPosition = task.position;
    const newStatus = dto.status;
    const newPosition = dto.position;

    if (oldStatus === newStatus && oldPosition === newPosition) {
      return task;
    }

    const movedTask = await this.prismaService.$transaction(async (tx) => {
      if (oldStatus === newStatus) {
        if (newPosition < oldPosition) {
          await tx.task.updateMany({
            where: {
              projectId,
              status: oldStatus,
              position: {
                gte: newPosition,
                lt: oldPosition,
              },
            },
            data: {
              position: {
                increment: 1,
              },
            },
          });
        } else {
          await tx.task.updateMany({
            where: {
              projectId,
              status: oldStatus,
              position: {
                gt: oldPosition,
                lte: newPosition,
              },
            },
            data: {
              position: {
                decrement: 1,
              },
            },
          });
        }
      } else {
        await tx.task.updateMany({
          where: {
            projectId,
            status: oldStatus,
            position: {
              gt: oldPosition,
            },
          },
          data: {
            position: {
              decrement: 1,
            },
          },
        });

        await tx.task.updateMany({
          where: {
            projectId,
            status: newStatus,
            position: {
              gte: newPosition,
            },
          },
          data: {
            position: {
              increment: 1,
            },
          },
        });
      }
      return tx.task.update({
        where: {
          id: taskId,
        },
        data: {
          status: newStatus,
          position: newPosition,
        },
      });
    });

    if (userId) {
      await this.activityService.create({
        organizationId,
        userId,
        action: ActivityActions.TASK_MOVED,
        entityType: ActivityEntityType.TASK,
        entityId: taskId,
        metadata: {
          title: task.title,
          fromStatus: oldStatus,
          toStatus: newStatus,
        },
      });
    }

    return movedTask;
  }
  async deleteTask(
    organizationId: string,
    projectId: string,
    taskId: string,
    userId?: string,
  ) {
    const task = await this.getTaskOrThrow(organizationId, projectId, taskId);
    const result = await this.prismaService.$transaction(async (tx) => {
      await tx.task.delete({
        where: {
          id: taskId,
        },
      });
      await tx.task.updateMany({
        where: {
          projectId,
          status: task.status,
          position: {
            gt: task.position,
          },
        },
        data: {
          position: {
            decrement: 1,
          },
        },
      });
      return { message: 'Task deleted successfully' };
    });

    if (userId) {
      await this.activityService.create({
        organizationId,
        userId,
        action: ActivityActions.TASK_DELETED,
        entityType: ActivityEntityType.TASK,
        entityId: taskId,
        metadata: {
          title: task.title,
        },
      });
    }

    return result;
  }
}
